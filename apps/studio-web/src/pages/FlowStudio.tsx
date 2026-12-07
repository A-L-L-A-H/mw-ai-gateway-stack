import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEdge, Background, Controls, MiniMap, ReactFlow, useEdgesState, useNodesState,
  type Connection, type Edge,
} from '@xyflow/react';
import {
  FLOW_PRESETS, FLOW_PRESET_VIEWS, MODEL_IDS, layoutFlowGraph, validateFlowGraph,
  type FlowGraph, type FlowNode, type FlowPreset,
} from '@calo/core';
import { useI18n } from '../i18n/index.ts';
import { apiFetch, describeError } from '../lib/api.ts';
import { nodeTypes, type CanvasNode } from '../components/flow/FlowNodeCard.tsx';
import { FlowToolbar } from '../components/flow/FlowToolbar.tsx';
import { NodeInspector } from '../components/flow/NodeInspector.tsx';
import { MobileFlowList } from '../components/flow/MobileFlowList.tsx';
import { useMediaQuery } from '../lib/useMediaQuery.ts';

/** Backend /api/flows row shape (includes graph_json; FlowSummarySchema omits it). */
interface FlowSummaryRow {
  id: string;
  name: string;
  alias: string;
  updatedAt: string;
  nodeCount: number;
  graph_json: string;
}

function toGraph(nodes: CanvasNode[], edges: Edge[], name: string): FlowGraph {
  return {
    version: 1,
    name,
    nodes: nodes.map((node) => ({
      id: node.id,
      type: (node.data.kind ?? 'guard') as FlowNode['type'],
      label: node.data.label,
      config: (node.data.config ?? {}) as FlowNode['config'],
    })),
    edges: edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target })),
  };
}

function toCanvas(graph: FlowGraph): { nodes: CanvasNode[]; edges: Edge[] } {
  const layout = layoutFlowGraph(graph);
  const positions = new Map(layout.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: 'calo',
      position: positions.get(node.id) ?? { x: 0, y: 0 },
      data: {
        label: node.label ?? node.id,
        kind: node.type,
        detail: node.config.modelId ?? node.config.timeoutMs?.toString(),
        config: node.config,
      },
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id, source: edge.source, target: edge.target, label: edge.label,
      animated: true,
    })),
  };
}

export function FlowStudio(): React.JSX.Element {
  const { t } = useI18n();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const initial = useMemo(() => toCanvas(FLOW_PRESET_VIEWS[0]?.graph ?? FLOW_PRESETS[0]!.graph), []);
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges);
  const [name, setName] = useState(FLOW_PRESETS[0]?.nameEn ?? 'Flow');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [versions, setVersions] = useState<{ id: number; name: string; created_at: string }[]>([]);
  const flowIdRef = useRef<string | null>(null);

  const graph = useMemo(() => toGraph(nodes, edges, name), [nodes, edges, name]);
  const validation = useMemo(() => validateFlowGraph(graph), [graph]);
  const selected = nodes.find((node) => node.id === selectedId) ?? null;

  const loadVersions = useCallback(() => {
    if (!flowIdRef.current) { setVersions([]); return; }
    void apiFetch<{ id: number; name: string; created_at: string }[]>(`/flows/${encodeURIComponent(flowIdRef.current)}/versions`)
      .then(setVersions).catch(() => setVersions([]));
  }, []);

  const load = useCallback((preset: FlowPreset) => {
    const view = toCanvas(preset.graph);
    setNodes(view.nodes); setEdges(view.edges); setName(preset.nameEn); setSelectedId(null);
    flowIdRef.current = null;
    setStatus(''); setError(''); setVersions([]);
  }, [setNodes, setEdges]);

  /** ?flow=<id> from the hash opens that saved flow instead of the default preset. */
  useEffect(() => {
    const query = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
    const flowId = query.get('flow');
    if (!flowId) return;
    void apiFetch<FlowSummaryRow[]>('/flows')
      .then((rows) => {
        const found = rows.find((row) => row.id === flowId);
        if (!found) return;
        const view = toCanvas(JSON.parse(found.graph_json) as FlowGraph);
        setNodes(view.nodes); setEdges(view.edges); setName(found.name); setSelectedId(null);
        flowIdRef.current = found.id;
        void apiFetch<{ id: number; name: string; created_at: string }[]>(`/flows/${encodeURIComponent(found.id)}/versions`)
          .then(setVersions).catch(() => setVersions([]));
      })
      .catch(() => { /* stay on the default preset */ });
  }, [setNodes, setEdges]);

  const updateNode = useCallback((id: string, patch: Partial<CanvasNode['data']>) => {
    setNodes((current) => current.map((node) => node.id === id
      ? { ...node, data: { ...node.data, ...patch } } : node));
  }, [setNodes]);

  const save = async (): Promise<string | null> => {
    const laidOut = layoutFlowGraph(graph);
    const positions = new Map(laidOut.nodes.map((n) => [n.id, n]));
    setNodes((current) => current.map((node) => {
      const position = positions.get(node.id);
      return position ? { ...node, position: { x: position.x, y: position.y } } : node;
    }));
    setError('');
    try {
      if (flowIdRef.current) {
        await apiFetch(`/flows/${encodeURIComponent(flowIdRef.current)}`, { method: 'PUT', body: JSON.stringify({ name, graph }) });
      } else {
        const created = await apiFetch<{ id: string }>('/flows', { method: 'POST', body: JSON.stringify({ name, graph }) });
        flowIdRef.current = created.id;
      }
      setStatus(t('flows.saved'));
      loadVersions();
      return flowIdRef.current;
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); return null; }
  };

  const rollback = async (versionId: number) => {
    const flowId = flowIdRef.current;
    if (!flowId) return;
    setError('');
    try {
      await apiFetch(`/flows/${encodeURIComponent(flowId)}/versions/${versionId}/rollback`, { method: 'POST' });
      const rows = await apiFetch<FlowSummaryRow[]>('/flows');
      const found = rows.find((row) => row.id === flowId);
      if (found) {
        const view = toCanvas(JSON.parse(found.graph_json) as FlowGraph);
        setNodes(view.nodes); setEdges(view.edges); setName(found.name); setSelectedId(null);
      }
      setStatus(t('flows.rolledBack'));
      loadVersions();
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  const test = async () => {
    setError('');
    const flowId = flowIdRef.current ?? await save();
    if (!flowId) return;
    try {
      const res = await apiFetch<{ valid: boolean; output?: string; skipped?: string }>(`/flows/${encodeURIComponent(flowId)}/test`, {
        method: 'POST', body: JSON.stringify({ prompt: 'Hello from Flow Studio test run.' }),
      });
      if (!res.valid) setError(t('studio.testFail'));
      else if (res.skipped) setStatus(`${t('studio.testOk')} (skipped: ${res.skipped})`);
      else if (res.output) setStatus(`${t('studio.testOk')} — ${res.output}`);
      else setStatus(t('studio.testOk'));
    } catch (cause) { setError(describeError(cause, (key, params) => t(key, params))); }
  };

  return (
    <div className="stack">
      <p className="eyebrow">CALO // STUDIO</p>
      <h1>{t('studio.h1')}</h1>
      <FlowToolbar
        name={name} onName={setName}
        onSave={() => void save()} onValidate={() => setStatus(
          validation.valid ? t('studio.valid', { count: graph.nodes.length })
            : `${t('studio.invalid')} ${validation.errors.map((e) => t(`errors.${e.messageKey}`)).join(' ')}`)}
        onTest={() => void test()}
        onReset={() => load(FLOW_PRESETS[0]!)}
      />
      <div className="row">
        {FLOW_PRESETS.map((preset) => (
          <button key={preset.id} type="button" className="btn" onClick={() => load(preset)}>
            {t(`flows.${preset.id === 'bot-cs-anti-tumbang' ? 'preset1' : preset.id === 'bedah-coding-skripsi' ? 'preset2' : 'preset3'}`)}
          </button>
        ))}
      </div>
      <p className="ok-text" role="status">{status}</p>
      <p role="alert" className="error-text">{error}</p>
      {versions.length > 0 && (
        <section className="panel stack" aria-labelledby="versions-title">
          <h2 id="versions-title" style={{ fontSize: '1rem' }}>{t('flows.versions')}</h2>
          <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {versions.slice(0, 5).map((v) => (
              <li key={v.id} className="row" style={{ justifyContent: 'space-between' }}>
                <span className="mono" style={{ fontSize: '.78rem' }}>{v.created_at} — {v.name}</span>
                <button type="button" className="btn" onClick={() => void rollback(v.id)}>{t('flows.rollback')}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid-2" style={{ gridTemplateColumns: 'minmax(0, 1fr) 280px' }}>
        <section aria-label={t('studio.toolbar')} style={{ minHeight: 480, border: '1px solid var(--color-line)', borderRadius: 2 }}>
          {isMobile ? (
            <div className="panel stack" style={{ border: 0 }}>
              <p className="muted">{t('studio.mobile')}</p>
              <MobileFlowList nodes={nodes} onChange={setNodes} selectedId={selectedId} onSelect={setSelectedId} />
            </div>
          ) : (
            <ReactFlow
              nodes={nodes} edges={edges} nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={(connection: Connection) => setEdges((current) => addEdge({
                ...connection, id: `e-${connection.source}-${connection.target}-${current.length}`, animated: true,
              }, current))}
              onNodeClick={(_, node) => setSelectedId(node.id)}
              fitView proOptions={{ hideAttribution: true }}
            >
              <Background color="var(--color-line)" />
              <Controls />
              <MiniMap />
            </ReactFlow>
          )}
        </section>
        <NodeInspector node={selected} modelIds={MODEL_IDS} onChange={(patch) => {
          if (selected) updateNode(selected.id, patch);
        }} />
      </div>
    </div>
  );
}
