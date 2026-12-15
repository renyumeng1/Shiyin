import { LogIn, Music4 } from 'lucide-react';

export interface AuthGateProps {
  title: string;
  description: string;
  onLogin: () => void;
}

export function AuthGate({ title, description, onLogin }: AuthGateProps) {
  return (
    <div style={{ paddingTop: 28 }}>
      <div className="empty-state">
        <div className="empty-state-icon">
          <Music4 size={26} />
        </div>
        <h2 className="empty-state-title">{title}</h2>
        <p className="empty-state-desc">{description}</p>
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 6 }}
          onClick={onLogin}
        >
          <LogIn size={15} />
          <span>登录 QQ 音乐账号</span>
        </button>
      </div>
    </div>
  );
}
