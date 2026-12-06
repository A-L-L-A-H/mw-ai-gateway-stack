/**
 * Tiny hash router. Avoids a dependency the workspace does not have and keeps
 * every screen addressable without a server-side rewrite in the SPA nginx config.
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

function currentPath(): string {
  const hash = window.location.hash.replace(/^#/, '');
  const path = hash.split('?')[0] ?? '';
  return path.startsWith('/') ? path : '/';
}

export function navigate(to: string): void {
  if (window.location.hash.replace(/^#/, '') === to) return;
  window.location.hash = to;
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const update = () => setPath(currentPath());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return path;
}

export function NavLink({ to, children, className, style, onClick }: {
  to: string;
  children: ReactNode;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  onClick?: (() => void) | undefined;
}): React.JSX.Element {
  const path = usePath();
  const active = path === to || (to !== '/' && path.startsWith(`${to}/`));
  return (
    <a href={`#${to}`} className={className}
      style={{ ...style, ...(active ? { borderColor: 'var(--color-volt)', color: 'var(--color-volt)' } : {}) }}
      aria-current={active ? 'page' : undefined}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => { event.preventDefault(); navigate(to); onClick?.(); }}>
      {children}
    </a>
  );
}

export function Link({ to, children, className, style, onClick }: {
  to: string;
  children: ReactNode;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  onClick?: (() => void) | undefined;
}): React.JSX.Element {
  return <NavLink to={to} className={className} style={style} onClick={onClick}>{children}</NavLink>;
}

export function useNavigate(): (to: string) => void {
  return useCallback(navigate, []);
}

/** Keeps focus on the main landmark after a route change. */
export function useRouteFocus(path: string): void {
  const previous = useRef(path);
  useEffect(() => {
    if (previous.current !== path) {
      previous.current = path;
      document.getElementById('main')?.focus();
    }
  }, [path]);
}
