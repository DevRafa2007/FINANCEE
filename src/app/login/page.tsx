"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PixelCard } from "@/components/pixel/PixelCard";
import { PixelButton } from "@/components/pixel/PixelButton";
import { PixelInput } from "@/components/pixel/PixelInput";
import { PixelIcon } from "@/components/pixel/PixelIcon";
import { PixelMascot } from "@/components/pixel/PixelMascot";
import { PixelBadge } from "@/components/pixel/PixelBadge";
import { useTheme } from "@/components/theme/ThemeProvider";

export default function LoginPage() {
  const router = useRouter();
  const { tokens } = useTheme();
  const [mode, setMode] = useState<"magic" | "password" | "signup">("magic");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!email.trim()) {
      setFeedback({ type: "error", text: "Digite seu e-mail." });
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const redirectTo = `${window.location.origin}/auth/callback`;

      if (mode === "magic") {
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        if (error) throw error;
        setFeedback({
          type: "success",
          text: "Link mágico enviado! Abra seu e-mail e toque no link para entrar no FINANCEE.",
        });
      } else if (mode === "password") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        document.cookie = "financee_demo=; path=/; max-age=0";
        router.push("/");
        router.refresh();
      } else {
        if (password.length < 6) {
          setFeedback({ type: "error", text: "A senha precisa ter pelo menos 6 caracteres." });
          setLoading(false);
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: redirectTo,
            data: { full_name: displayName.trim() || email.split("@")[0] },
          },
        });
        if (error) throw error;
        if (data.session) {
          document.cookie = "financee_demo=; path=/; max-age=0";
          router.push("/");
          router.refresh();
        } else {
          setFeedback({
            type: "success",
            text: "Conta criada! Confira seu e-mail para confirmar o cadastro.",
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao autenticar.";
      setFeedback({ type: "error", text: msg });
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setFeedback(null);
    setGoogleLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) throw error;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Ative o provedor Google no painel do Supabase Auth para usar login com Google.";
      setFeedback({ type: "error", text: msg });
      setGoogleLoading(false);
    }
  }

  function handleEnterDemo() {
    document.cookie = "financee_demo=1; path=/; max-age=2592000; SameSite=Lax";
    window.location.href = "/";
  }

  return (
    <main className="min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {/* Hero Header */}
        <PixelCard variant="hero" padding="lg" className="text-center">
          <div className="flex flex-col items-center gap-3">
            <PixelMascot
              mascot={tokens.mascot}
              size={72}
              speech="Bem-vindo ao FINANCEE! Vamos organizar seu tesouro?"
            />
            <div>
              <h1
                className="font-pixel-heading text-2xl sm:text-3xl font-bold tracking-tight"
                style={{ color: "#111827" }}
              >
                FINANCEE
              </h1>
              <p className="text-sm font-medium mt-1" style={{ color: "#1F2937" }}>
                Seu RPG financeiro personalizável em pixel art
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              <PixelBadge variant="accent" icon="bank">
                Open Finance
              </PixelBadge>
              <PixelBadge variant="income" icon="card">
                Parcelas Futuras
              </PixelBadge>
              <PixelBadge variant="warning" icon="flame">
                Metas &amp; Foguinho
              </PixelBadge>
            </div>
          </div>
        </PixelCard>

        {/* Auth Card */}
        <PixelCard padding="lg">
          <div className="grid grid-cols-3 gap-2 mb-4">
            {(
              [
                { id: "magic", label: "Link Mágico" },
                { id: "password", label: "Entrar" },
                { id: "signup", label: "Criar Conta" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setFeedback(null);
                }}
                className="min-h-[44px] px-2 text-xs font-bold uppercase tracking-wide cursor-pointer pixel-press"
                style={{
                  backgroundColor:
                    mode === tab.id ? "var(--fin-primary)" : "var(--fin-surface-alt)",
                  color: mode === tab.id ? "var(--fin-primary-text)" : "var(--fin-text)",
                  border: "var(--fin-border-width) solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {mode === "signup" && (
              <PixelInput
                label="Nome do jogador"
                placeholder="Ex.: Rafael"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                icon="crown"
              />
            )}

            <PixelInput
              label="E-mail"
              type="email"
              placeholder="voce@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />

            {mode !== "magic" && (
              <PixelInput
                label="Senha"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            )}

            {feedback && (
              <div
                role="alert"
                className="p-3 text-xs font-semibold flex items-start gap-2"
                style={{
                  backgroundColor:
                    feedback.type === "error"
                      ? "color-mix(in srgb, var(--fin-expense-color) 14%, var(--fin-surface))"
                      : "color-mix(in srgb, var(--fin-income-color) 14%, var(--fin-surface))",
                  border: "2px solid var(--fin-border)",
                  borderRadius: "var(--fin-border-radius)",
                  color: "var(--fin-text)",
                }}
              >
                <PixelIcon
                  name={feedback.type === "error" ? "alert" : "check"}
                  size={16}
                  className="shrink-0 mt-0.5"
                />
                <span>{feedback.text}</span>
              </div>
            )}

            <PixelButton
              type="submit"
              variant="primary"
              fullWidth
              loading={loading}
              icon="theme"
            >
              {mode === "magic"
                ? "Enviar Link Mágico"
                : mode === "password"
                  ? "Entrar no FINANCEE"
                  : "Criar Minha Conta Grátis"}
            </PixelButton>
          </form>

          <div className="my-4 flex items-center gap-2">
            <div className="h-[2px] flex-1" style={{ backgroundColor: "var(--fin-border)", opacity: 0.25 }} />
            <span className="text-xs font-bold uppercase" style={{ color: "var(--fin-text-muted)" }}>
              ou
            </span>
            <div className="h-[2px] flex-1" style={{ backgroundColor: "var(--fin-border)", opacity: 0.25 }} />
          </div>

          <div className="space-y-2.5">
            <PixelButton
              type="button"
              variant="secondary"
              fullWidth
              loading={googleLoading}
              onClick={handleGoogleLogin}
              icon="sparkle"
            >
              Continuar com Google
            </PixelButton>

            <PixelButton
              type="button"
              variant="accent"
              fullWidth
              onClick={handleEnterDemo}
              icon="gamepad"
            >
              Explorar Agora (Modo Demo Completo)
            </PixelButton>
          </div>
        </PixelCard>

        <p className="text-center text-xs" style={{ color: "var(--fin-text-muted)" }}>
          100% gratuito • Dados protegidos com RLS no Supabase
        </p>
      </div>
    </main>
  );
}
