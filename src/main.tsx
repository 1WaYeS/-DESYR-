import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './desyr-home.css';
import './ui-clarity.css';
import { configureRendering } from './rendering-performance';

configureRendering();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

