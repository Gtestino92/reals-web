import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { UpdateProvider } from './update/UpdateProvider';
import './styles/tokens.css';
import './styles/global.css';
import { abandonRedirect, captureReturn, invalidateReturn } from './phone/telegram';

captureReturn();
window.addEventListener('pagehide', invalidateReturn);
window.addEventListener('pageshow', event => { if (event.persisted) abandonRedirect(); });
const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing React root element.');
}

createRoot(root).render(
  <StrictMode>
    <UpdateProvider>
      <App />
    </UpdateProvider>
  </StrictMode>,
);
