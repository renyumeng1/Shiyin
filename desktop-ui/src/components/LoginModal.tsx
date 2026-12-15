import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  QrCode,
  RefreshCw,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ContractError,
  DesktopApi,
  Login,
  LoginMethod,
  Session,
  formatErrorMessage,
  normalizeContractError,
} from '../api/contract';

export interface LoginModalProps {
  open: boolean;
  api: DesktopApi;
  onClose: () => void;
  onSignedIn: (session: Session) => void;
  pollIntervalMs?: number;
}

const DEFAULT_POLL_INTERVAL_MS = 1800;
const MAX_TRANSIENT_POLL_ERRORS = 6;

export function LoginModal({
  open,
  api,
  onClose,
  onSignedIn,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}: LoginModalProps) {
  const [method, setMethod] = useState<LoginMethod>('QQ');
  const [login, setLogin] = useState<Login | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<ContractError | null>(null);
  const [transientNotice, setTransientNotice] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [countryCode, setCountryCode] = useState('86');
  const [code, setCode] = useState('');

  // Keep latest callbacks/props in refs so parent re-renders never restart an active QR flow.
  const apiRef = useRef(api);
  apiRef.current = api;
  const onSignedInRef = useRef(onSignedIn);
  onSignedInRef.current = onSignedIn;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pollIntervalRef = useRef(pollIntervalMs);
  pollIntervalRef.current = pollIntervalMs;

  const flowGenRef = useRef(0);
  const activeLoginIdRef = useRef<string | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollInFlightRef = useRef(false);
  const startInFlightRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollInFlightRef.current = false;
  }, []);

  const cancelActiveFlow = useCallback(async () => {
    flowGenRef.current += 1;
    stopPolling();
    startInFlightRef.current = false;
    consecutiveErrorsRef.current = 0;

    const idToCancel = activeLoginIdRef.current;
    activeLoginIdRef.current = null;

    // Immediately clear QR data URL and code from memory.
    setLogin(null);
    setCode('');
    setTransientNotice(null);

    if (idToCancel) {
      try {
        await apiRef.current.loginCancel({ loginId: idToCancel });
      } catch {
        // Best-effort cancellation on close/switch.
      }
    }
  }, [stopPolling]);

  const schedulePoll = useCallback(
    (loginId: string, gen: number, delayMs?: number) => {
      stopPolling();
      const waitMs = delayMs ?? pollIntervalRef.current;
      pollTimerRef.current = setTimeout(async () => {
        pollTimerRef.current = null;
        if (
          flowGenRef.current !== gen ||
          activeLoginIdRef.current !== loginId ||
          pollInFlightRef.current
        ) {
          return;
        }
        pollInFlightRef.current = true;
        try {
          const next = await apiRef.current.loginPoll({ loginId });
          pollInFlightRef.current = false;
          if (
            flowGenRef.current !== gen ||
            activeLoginIdRef.current !== loginId
          ) {
            return;
          }

          // Successful poll resets transient error count & warning.
          consecutiveErrorsRef.current = 0;
          setTransientNotice(null);
          setError(null);

          if (next.state === 'signedIn' && next.session) {
            stopPolling();
            activeLoginIdRef.current = null;
            setLogin({ ...next, qrDataUrl: null });
            onSignedInRef.current(next.session);
            return;
          }

          if (next.state === 'expired') {
            stopPolling();
            activeLoginIdRef.current = null;
            setLogin({ ...next, qrDataUrl: null });
            return;
          }

          // Preserve existing qrDataUrl across waiting/scanned polls when poll omits or empties it.
          const nextQr =
            next.qrDataUrl && next.qrDataUrl.trim().length > 0
              ? next.qrDataUrl
              : null;
          setLogin((prev) => ({
            ...next,
            qrDataUrl: nextQr ?? prev?.qrDataUrl ?? null,
          }));
          schedulePoll(loginId, gen);
        } catch (rawError) {
          pollInFlightRef.current = false;
          if (
            flowGenRef.current !== gen ||
            activeLoginIdRef.current !== loginId
          ) {
            return;
          }
          const err = normalizeContractError(rawError);
          const isTransient =
            err.retryable ||
            err.code === 'NETWORK' ||
            err.code === 'RATE_LIMITED';

          if (
            isTransient &&
            consecutiveErrorsRef.current < MAX_TRANSIENT_POLL_ERRORS
          ) {
            consecutiveErrorsRef.current += 1;
            const baseMs = pollIntervalRef.current;
            const backoffMs =
              err.code === 'RATE_LIMITED'
                ? Math.min(Math.round(baseMs * 2), 4500)
                : Math.min(
                    Math.round(baseMs * (1 + consecutiveErrorsRef.current * 0.35)),
                    Math.min(Math.round(baseMs * 2.5), 4500)
                  );
            setTransientNotice(
              err.code === 'RATE_LIMITED'
                ? '请求稍快，正在自动放慢检测频率...'
                : '网络短暂波动，正在自动重试检测扫码状态...'
            );
            // Keep existing QR intact and continue polling.
            schedulePoll(loginId, gen, backoffMs);
            return;
          }

          // Exhausted retries or fatal poll error: stop polling (no infinite loop)
          // while keeping the existing QR image visible until the user retries or refreshes.
          stopPolling();
          setTransientNotice(null);
          setError(err);
        }
      }, waitMs);
    },
    [stopPolling]
  );

  const resumePolling = useCallback(() => {
    const loginId = activeLoginIdRef.current;
    if (!loginId) {
      return;
    }
    consecutiveErrorsRef.current = 0;
    setError(null);
    setTransientNotice(null);
    schedulePoll(loginId, flowGenRef.current, 150);
  }, [schedulePoll]);

  const startQrLogin = useCallback(
    async (qrMethod: 'QQ' | 'WX', forceRestart = false) => {
      if (startInFlightRef.current && !forceRestart) {
        return;
      }
      await cancelActiveFlow();
      const gen = flowGenRef.current;
      startInFlightRef.current = true;
      setLoading(true);
      setError(null);
      setTransientNotice(null);

      try {
        const result = await apiRef.current.loginStart({ method: qrMethod });
        if (flowGenRef.current !== gen) {
          await apiRef.current
            .loginCancel({ loginId: result.loginId })
            .catch(() => {});
          return;
        }
        startInFlightRef.current = false;
        activeLoginIdRef.current = result.loginId;
        setLogin(result);
        setLoading(false);

        if (result.state === 'signedIn' && result.session) {
          activeLoginIdRef.current = null;
          setLogin({ ...result, qrDataUrl: null });
          onSignedInRef.current(result.session);
        } else if (result.state === 'expired') {
          activeLoginIdRef.current = null;
          setLogin({ ...result, qrDataUrl: null });
        } else if (result.state === 'waiting' || result.state === 'scanned') {
          schedulePoll(result.loginId, gen);
        }
      } catch (rawError) {
        if (flowGenRef.current !== gen) {
          return;
        }
        startInFlightRef.current = false;
        setLoading(false);
        setError(normalizeContractError(rawError));
      }
    },
    [cancelActiveFlow, schedulePoll]
  );

  // Only start/reset login flow when modal visibility or selected method genuinely changes.
  useEffect(() => {
    if (!open) {
      void cancelActiveFlow();
      setError(null);
      setTransientNotice(null);
      setLoading(false);
      setVerifying(false);
      return;
    }

    if (method === 'QQ' || method === 'WX') {
      void startQrLogin(method, true);
    } else {
      void cancelActiveFlow();
      setError(null);
      setTransientNotice(null);
      setLoading(false);
    }

    return () => {
      stopPolling();
    };
  }, [open, method, startQrLogin, cancelActiveFlow, stopPolling]);

  const handleClose = useCallback(() => {
    void cancelActiveFlow();
    onCloseRef.current();
  }, [cancelActiveFlow]);

  const handleSendPhoneCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedPhone = phone.trim();
    const cleanedCountry = countryCode.trim().replace(/^\+/, '') || '86';
    if (!cleanedPhone || startInFlightRef.current) {
      return;
    }

    await cancelActiveFlow();
    const gen = flowGenRef.current;
    startInFlightRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const result = await apiRef.current.loginStart({
        method: 'phone',
        phone: cleanedPhone,
        countryCode: cleanedCountry,
      });
      if (flowGenRef.current !== gen) {
        await apiRef.current
          .loginCancel({ loginId: result.loginId })
          .catch(() => {});
        return;
      }
      startInFlightRef.current = false;
      activeLoginIdRef.current = result.loginId;
      setLogin(result);
      setLoading(false);
    } catch (rawError) {
      if (flowGenRef.current !== gen) {
        return;
      }
      startInFlightRef.current = false;
      setLoading(false);
      setError(normalizeContractError(rawError));
    }
  };

  const handleVerifyPhoneCode = async (e: FormEvent) => {
    e.preventDefault();
    const loginId = activeLoginIdRef.current;
    const codeStr = code.trim();
    if (!loginId || !codeStr || verifying) {
      return;
    }
    const gen = flowGenRef.current;
    setVerifying(true);
    setError(null);
    try {
      const result = await apiRef.current.loginVerify({ loginId, code: codeStr });
      if (flowGenRef.current !== gen) {
        return;
      }
      setVerifying(false);
      if (result.state === 'signedIn' && result.session) {
        activeLoginIdRef.current = null;
        setCode('');
        setLogin(null);
        onSignedInRef.current(result.session);
      } else {
        setLogin(result);
      }
    } catch (rawError) {
      if (flowGenRef.current !== gen) {
        return;
      }
      setVerifying(false);
      setError(normalizeContractError(rawError));
    }
  };

  if (!open) {
    return null;
  }

  const isQrActive =
    (method === 'QQ' || method === 'WX') &&
    (loading || login?.state === 'waiting' || login?.state === 'scanned');

  const qrStateMessage = (() => {
    if (loading) {
      return '正在生成登录二维码...';
    }
    switch (login?.state) {
      case 'waiting':
        return method === 'QQ'
          ? '请使用手机 QQ 扫描二维码登录'
          : '请使用微信扫描二维码登录';
      case 'scanned':
        return '已扫描，请在手机端确认授权登录';
      case 'expired':
        return '二维码已过期，请点击下方按钮重新获取';
      case 'signedIn':
        return '登录成功，正在同步账号曲库...';
      default:
        return '准备获取二维码';
    }
  })();

  const handleBackdropClick = () => {
    // Avoid accidental dismissal while user is actively scanning QR code.
    if (isQrActive) {
      return;
    }
    handleClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      data-no-drag="true"
      onClick={handleBackdropClick}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="login-modal-title" className="modal-title">
            登录 QQ 音乐账号
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭登录窗口"
            onClick={handleClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="login-method-tabs" role="tablist" aria-label="登录方式">
            <button
              type="button"
              role="tab"
              aria-selected={method === 'QQ'}
              className={`login-method-tab ${method === 'QQ' ? 'active' : ''}`}
              onClick={() => {
                if (method !== 'QQ') {
                  setMethod('QQ');
                }
              }}
            >
              QQ 扫码
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'WX'}
              className={`login-method-tab ${method === 'WX' ? 'active' : ''}`}
              onClick={() => {
                if (method !== 'WX') {
                  setMethod('WX');
                }
              }}
            >
              微信扫码
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'phone'}
              className={`login-method-tab ${method === 'phone' ? 'active' : ''}`}
              onClick={() => {
                if (method !== 'phone') {
                  setMethod('phone');
                }
              }}
            >
              手机号
            </button>
          </div>

          {error && (
            <div className="status-banner error" role="alert">
              <div className="status-banner-left">
                <AlertCircle size={16} />
                <span>{formatErrorMessage(error)}</span>
              </div>
              {activeLoginIdRef.current &&
                login?.qrDataUrl &&
                login.state !== 'expired' && (
                  <div className="status-banner-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={resumePolling}
                      data-testid="resume-poll-btn"
                    >
                      继续检测
                    </button>
                  </div>
                )}
            </div>
          )}

          {transientNotice && !error && (
            <div className="status-banner info" role="status">
              <div className="status-banner-left">
                <WifiOff size={15} />
                <span>{transientNotice}</span>
              </div>
            </div>
          )}

          {method === 'QQ' || method === 'WX' ? (
            <div className="qr-panel">
              <div
                className={`qr-frame ${login?.state === 'expired' ? 'is-expired' : ''}`}
                data-qr-state={login?.state ?? (loading ? 'loading' : 'idle')}
              >
                {loading ? (
                  <Loader2 size={32} className="spin" color="#EC4141" />
                ) : login?.qrDataUrl && login.state !== 'expired' ? (
                  <img
                    src={login.qrDataUrl}
                    alt={`${method === 'QQ' ? 'QQ' : '微信'}登录二维码`}
                    draggable={false}
                  />
                ) : login?.state === 'expired' ? (
                  <div
                    className="qr-expired-overlay"
                    data-testid="qr-expired-overlay"
                  >
                    <QrCode
                      size={112}
                      className="qr-expired-backdrop-icon"
                      aria-hidden="true"
                    />
                    <div className="qr-expired-mask">
                      <span className="qr-expired-label">二维码已过期</span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={loading}
                        onClick={() => void startQrLogin(method, true)}
                        data-testid="qr-expired-refresh-btn"
                      >
                        <RefreshCw size={13} />
                        <span>点击刷新</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="qr-expired-overlay"
                    data-testid="qr-unavailable-overlay"
                  >
                    <QrCode
                      size={92}
                      className="qr-expired-backdrop-icon"
                      aria-hidden="true"
                    />
                    <div className="qr-expired-mask">
                      <span className="qr-expired-label">
                        {error ? '二维码获取失败' : '暂无可用二维码'}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={loading}
                        onClick={() => void startQrLogin(method, true)}
                        data-testid="qr-retry-load-btn"
                      >
                        <RefreshCw size={13} />
                        <span>重新获取</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="qr-state-text" data-testid="qr-state-text">
                {login?.state === 'scanned' && (
                  <CheckCircle2
                    size={15}
                    style={{
                      verticalAlign: '-2px',
                      marginRight: 6,
                      color: 'var(--accent-emerald)',
                    }}
                  />
                )}
                {qrStateMessage}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${login?.state === 'expired' ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={loading}
                  onClick={() => void startQrLogin(method, true)}
                  data-testid="refresh-qr-btn"
                >
                  <RefreshCw size={13} />
                  <span>{login?.state === 'expired' ? '重新获取二维码' : '刷新二维码'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleClose}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <div className="phone-form">
              <form onSubmit={handleSendPhoneCode} className="phone-form">
                <label className="form-label">
                  <span>手机号</span>
                  <div className="phone-row">
                    <input
                      type="text"
                      inputMode="numeric"
                      className="inline-text-input country-input"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, ''))}
                      aria-label="国际区号"
                      placeholder="86"
                    />
                    <input
                      type="tel"
                      className="inline-text-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="输入手机号"
                      autoComplete="tel-national"
                    />
                  </div>
                </label>

                <button
                  type="submit"
                  className="btn btn-secondary"
                  disabled={loading || !phone.trim()}
                >
                  {loading ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Smartphone size={15} />
                  )}
                  <span>{login?.state === 'codeSent' ? '重新发送验证码' : '发送验证码'}</span>
                </button>
              </form>

              {login?.state === 'codeSent' && (
                <form onSubmit={handleVerifyPhoneCode} className="phone-form">
                  <label className="form-label">
                    <span>短信验证码</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="inline-text-input"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="输入收到的验证码"
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={verifying || !code.trim()}
                  >
                    {verifying && <Loader2 size={15} className="spin" />}
                    <span>验证并登录</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
