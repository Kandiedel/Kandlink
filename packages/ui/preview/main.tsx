import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '../src/styles/index.css';
import { ToastProvider } from '../src/index.ts';
import { App } from './App.tsx';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('Preview root element #root is missing.');
}
createRoot(container).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
