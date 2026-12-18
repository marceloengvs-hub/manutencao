import { useState, useEffect, useRef } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Mail, Lock, User, ArrowRight, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import BrandIcon from '../components/BrandIcon'

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: {
            client_id: string
            nonce?: string
            callback: (res: { credential?: string }) => void
            use_fedcm_for_prompt?: boolean
          }) => void
          renderButton: (
            el: HTMLElement,
            opts: {
              type?: 'standard' | 'icon'
              theme?: 'outline' | 'filled_blue' | 'filled_black'
              size?: 'large' | 'medium' | 'small'
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
              shape?: 'rectangular' | 'pill' | 'circle' | 'square'
              width?: number
              locale?: string
            }
          ) => void
        }
      }
    }
  }
}

async function generateNoncePair(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const encoder = new TextEncoder()
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoder.encode(rawNonce))
  const hashedNonce = Array.from(new Uint8Array(hashBuffer), (b) => b.toString(16).padStart(2, '0')).join('')
  return { rawNonce, hashedNonce }
}

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '224738342762-13m531jb8r3oo65le3fdqje07psgq6l3.apps.googleusercontent.com'

export default function Login() {
  const { user, loading, signInWithGoogle, signInWithGoogleIdToken, signInWithEmail, signUpWithEmail } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [nome, setNome] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [gisReady, setGisReady] = useState(false)
  const [gisAuthenticating, setGisAuthenticating] = useState(false)
  const googleBtnRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || user || loading) return
    let cancelled = false
    let attempts = 0

    const initGis = async () => {
      const gsi = window.google?.accounts?.id
      if (!gsi || !googleBtnRef.current) {
        if (!cancelled && attempts < 40) {
          attempts++
          setTimeout(initGis, 150)
        }
        return
      }

      try {
        const { rawNonce, hashedNonce } = await generateNoncePair()
        if (cancelled || !googleBtnRef.current) return

        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          callback: async (response) => {
            if (!response.credential) {
              toast.error('Não foi possível obter a credencial do Google.')
              return
            }
            setGisAuthenticating(true)
            const { error } = await signInWithGoogleIdToken(response.credential, rawNonce)
            if (error) {
              toast.error(error)
            }
            setGisAuthenticating(false)
          },
        })

        googleBtnRef.current.innerHTML = ''
        gsi.renderButton(googleBtnRef.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          width: 310,
          locale: 'pt-BR',
        })
        setGisReady(true)
      } catch (err) {
        console.error('Erro ao inicializar Google Identity Services:', err)
      }
    }

    initGis()
    return () => {
      cancelled = true
    }
  }, [user, loading, signInWithGoogleIdToken])

  if (!loading && user) return <Navigate to="/home" replace />

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) return
    if (mode === 'register' && !nome) return

    setSubmitting(true)
    let result: { error: string | null }

    if (mode === 'login') {
      result = await signInWithEmail(email, password)
    } else {
      result = await signUpWithEmail(email, password, nome)
    }

    if (result.error) {
      toast.error(result.error)
    } else if (mode === 'register') {
      toast.success('Conta criada! Verifique seu email para confirmar.')
    }
    setSubmitting(false)
  }

  return (
    <div
      className="flex items-center justify-center min-h-screen p-4"
      style={{ background: 'var(--color-surface-main)' }}
    >
      {/* Ambient glow */}
      <div
        className="fixed top-0 right-0 w-[500px] h-[500px] pointer-events-none"
        style={{
          background: 'radial-gradient(circle, rgba(249,115,22,0.06) 0%, transparent 70%)',
        }}
      />

      <div
        className="w-full max-w-sm animate-slide-up"
        style={{
          background: 'var(--color-surface-panel)',
          border: '1px solid var(--color-border-default)',
          borderRadius: '2px',
        }}
      >
        {/* Top accent bar */}
        <div style={{ height: '2px', background: 'var(--color-accent)' }} />

        <div className="px-8 py-10 flex flex-col items-center">
          {/* Logo */}
          <div
            className="w-16 h-16 flex items-center justify-center mb-6"
            style={{
              background: 'transparent',
            }}
          >
            <BrandIcon size={64} />
          </div>

          <h1
            className="text-2xl font-bold tracking-tight mb-1"
            style={{ color: 'var(--color-text-heading)' }}
          >
            IPElab MAN
          </h1>
          <p className="text-sm mb-6" style={{ color: 'var(--color-text-muted)' }}>
            Sistema de Manutenção Preventiva
          </p>

          {/* Formulário de E-mail/Senha desabilitado temporariamente */}
          {false && (
            <>
              {/* Email/Password Form */}
              <form onSubmit={handleEmailSubmit} className="w-full flex flex-col gap-3 mb-5">
                {mode === 'register' && (
                  <div className="relative">
                    <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-text-muted)' }} />
                    <input
                      type="text"
                      placeholder="Nome completo"
                      value={nome}
                      onChange={e => setNome(e.target.value)}
                      className="form-input pl-10"
                      required
                    />
                  </div>
                )}
                <div className="relative">
                  <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-text-muted)' }} />
                  <input
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="form-input pl-10"
                    required
                  />
                </div>
                <div className="relative">
                  <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-text-muted)' }} />
                  <input
                    type="password"
                    placeholder="Senha (mín. 6 caracteres)"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    className="form-input pl-10"
                    minLength={6}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary w-full py-3"
                  disabled={submitting}
                  style={{ gap: '8px' }}
                >
                  {submitting ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <ArrowRight size={16} />
                  )}
                  {mode === 'login' ? 'Entrar' : 'Criar Conta'}
                </button>
              </form>

              {/* Toggle mode */}
              <button
                type="button"
                onClick={() => setMode(m => m === 'login' ? 'register' : 'login')}
                className="text-xs mb-5 transition-colors"
                style={{
                  color: 'var(--color-text-secondary)',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {mode === 'login' ? 'Não tem conta? Criar agora' : 'Já tem conta? Entrar'}
              </button>

              {/* Divider */}
              <div className="flex items-center gap-3 w-full mb-5">
                <div className="flex-1" style={{ height: '1px', background: 'var(--color-border-default)' }} />
                <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>ou</span>
                <div className="flex-1" style={{ height: '1px', background: 'var(--color-border-default)' }} />
              </div>
            </>
          )}


          {/* Google Identity Services Button (sem expor supabase.co) */}
          <div className="w-full flex flex-col items-center gap-3">
            <div
              ref={googleBtnRef}
              className="w-full flex justify-center min-h-[44px]"
              style={{ opacity: gisAuthenticating ? 0.6 : 1, pointerEvents: gisAuthenticating ? 'none' : 'auto' }}
            />
            {gisAuthenticating && (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
                <Loader2 size={14} className="animate-spin" />
                Autenticando com Google...
              </div>
            )}
            {!gisReady && (
              <button
                onClick={signInWithGoogle}
                disabled={loading}
                className="btn-secondary w-full py-3 text-sm font-medium"
                style={{ gap: '12px' }}
              >
                <svg viewBox="0 0 24 24" width="18" height="18">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                Entrar com Google
              </button>
            )}
          </div>

          <p className="text-xs mt-6 text-center" style={{ color: 'var(--color-text-muted)' }}>
            Acesso restrito a membros autorizados do laboratório.
          </p>
        </div>
      </div>
    </div>
  )
}
