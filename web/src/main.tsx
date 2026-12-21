import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { createDefaultTransport } from './api';
import './styles.css';

const transport = createDefaultTransport();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App transport={transport} />
    </BrowserRouter>
  </StrictMode>,
);
