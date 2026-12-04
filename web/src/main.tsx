import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorScreen } from './components/ErrorScreen';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <ErrorScreen>
    <App />
  </ErrorScreen>,
);
