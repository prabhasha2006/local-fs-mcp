import { createRoot } from 'react-dom/client';
import { Admin } from './admin';
import './index.css';

function App() {
  return (
    <main>
      <h1>LocalPilot</h1>
      <p className="lead">Let AI tools work with folders on your PC. You choose what is shared and approve changes.</p>

      <h2>How it works</h2>
      <ol>
        <li>Run LocalPilot on your PC and pick the folders to share.</li>
        <li>Connect your AI tool through a tunnel.</li>
        <li>Review proposed changes in the panel.</li>
      </ol>

      <h2>LocalPilot Server</h2>
      <p>A hosted connection with no sign-up is in development and not available yet.</p>
      <p className="note">When it launches, requests and file contents will pass through our server.</p>
    </main>
  );
}

const isAdmin = location.pathname.replace(/\/+$/, '') === '/admin';
createRoot(document.getElementById('root')!).render(isAdmin ? <Admin /> : <App />);
