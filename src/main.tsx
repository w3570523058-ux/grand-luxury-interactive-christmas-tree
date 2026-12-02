import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// MediaPipe WASM routes C++ INFO/WARNING delegate messages through Emscripten's `console.error`.
// Downgrade those benign TFLite/MediaPipe status lines to `console.info` while keeping real errors intact.
const originalConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const first = typeof args[0] === 'string' ? args[0] : '';
  if (
    first.startsWith('INFO: Created TensorFlow Lite') ||
    /^[IW]\d{4}\s+\d{2}:\d{2}:\d{2}/.test(first)
  ) {
    console.info(...args);
    return;
  }
  originalConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
