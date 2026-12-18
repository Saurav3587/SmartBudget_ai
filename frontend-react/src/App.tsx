/**
 * Minimal application root placeholder after clearing legacy UI files.
 */
export default function App() {
  return (
    <main
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        background: '#FFF6EE',
        color: '#1A1410',
        textAlign: 'center',
      }}
    >
      <div>
        <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>Kuberix</h1>
        <p style={{ margin: '8px 0 0', fontSize: '0.875rem', opacity: 0.72 }}>
          UI cleared — ready for the new mobile-only UI.
        </p>
      </div>
    </main>
  );
}
