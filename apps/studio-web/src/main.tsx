import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts.ts';
import { App } from './App.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Root element missing');
createRoot(root).render(<StrictMode><App /></StrictMode>);
