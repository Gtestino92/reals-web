import './chat.css';

/**
 * Initial Second Chat preparation (explicit entry or restoration). Shares the conversation header
 * so the ready chat replaces only the body. Never used once a chat has been presented.
 */
export function SecondChatLoading({ partnerName }: { partnerName?: string | null | undefined }) {
  const name = partnerName?.trim();
  return <section className="first-chat second-chat second-chat-loading" aria-label="Segundo chat" aria-busy="true">
    <header className="chat-heading chat-heading-actions second-chat-heading">
      <div className="chat-identity">{name && <p className="chat-phase">SEGUNDO CHAT</p>}<h2>{name || 'Segundo chat'}</h2></div>
    </header>
    <div className="second-chat-loading-body">
      <span className="startup-indicator" aria-hidden="true"/>
      <p role="status">Cargando el segundo chat…</p>
    </div>
  </section>;
}
