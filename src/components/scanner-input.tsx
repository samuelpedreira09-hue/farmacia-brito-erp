"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { m, useReducedMotion, type Variants } from "motion/react";
import { Barcode, CheckCircle2, XCircle } from "lucide-react";
import { isValidEan, onlyDigits } from "@/lib/validators";
import { cn } from "@/lib/utils";

export interface ScannerInputProps {
  onScan: (ean: string, meta: { source: "scanner" | "manual" }) => void;
  onInvalidScan?: (raw: string, message: string) => void;
  autoFocus?: boolean;
  clearOnSuccess?: boolean;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  className?: string;
}

type FeedbackState = "idle" | "success" | "error";

const SCANNER_KEY_GAP_MS = 50;
const FEEDBACK_DURATION_MS = 1200;

const SHAKE = { x: [0, -6, 6, -4, 4, 0], scale: 1, transition: { duration: 0.22 } };
const PULSE = { scale: [1, 1.012, 1], x: 0, transition: { duration: 0.2 } };

const SCANNER_VARIANTS: Variants = {
  idle: { x: 0, scale: 1 },
  "error-a": SHAKE,
  "error-b": SHAKE,
  "success-a": PULSE,
  "success-b": PULSE,
};

export function ScannerInput({
  onScan,
  onInvalidScan,
  autoFocus = false,
  clearOnSuccess = true,
  placeholder = "Bipe o código de barras ou digite o EAN e pressione Enter...",
  label = "Leitor de código de barras",
  disabled = false,
  className,
}: ScannerInputProps) {
  const inputId = useId();
  const errorId = useId();
  const shouldReduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);

  const [value, setValue] = useState("");
  const [feedback, setFeedback] = useState<FeedbackState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pulseKey, setPulseKey] = useState(0);

  const lastKeyTimeRef = useRef<number>(0);
  const fastBurstCountRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (autoFocus && !disabled) {
      inputRef.current?.focus();
    }
  }, [autoFocus, disabled]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const scheduleFeedbackReset = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setFeedback("idle");
    }, FEEDBACK_DURATION_MS);
  };

  const submitCode = (rawInput: string, source: "scanner" | "manual") => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    // Aceita só dígitos com separadores visuais (espaço, hífen, ponto); repassa apenas os dígitos.
    const digits = onlyDigits(trimmed);
    if (!/^[\d\s.-]+$/.test(trimmed) || !isValidEan(digits)) {
      const msg =
        "Código de barras inválido. Informe um EAN/GTIN de 8, 12, 13 ou 14 dígitos válido.";
      setFeedback("error");
      setErrorMessage(msg);
      setPulseKey((k) => k + 1);
      scheduleFeedbackReset();
      onInvalidScan?.(trimmed, msg);
      return;
    }

    setFeedback("success");
    setErrorMessage(null);
    setPulseKey((k) => k + 1);
    scheduleFeedbackReset();
    onScan(digits, { source });
    if (clearOnSuccess) {
      setValue("");
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const now = performance.now();

    if (event.key === "Enter") {
      event.preventDefault();
      const source: "scanner" | "manual" =
        fastBurstCountRef.current >= 4 ? "scanner" : "manual";
      fastBurstCountRef.current = 0;
      lastKeyTimeRef.current = 0;
      submitCode(value, source);
      return;
    }

    if (event.key.length === 1) {
      const delta = now - lastKeyTimeRef.current;
      if (lastKeyTimeRef.current > 0 && delta <= SCANNER_KEY_GAP_MS) {
        fastBurstCountRef.current += 1;
      } else {
        fastBurstCountRef.current = 0;
      }
      lastKeyTimeRef.current = now;
    }
  };

  // O mesmo <m.div> (e o mesmo <input>) vive durante toda a sessão de leitura: remontar
  // o subtree perderia o foco e a próxima leitura do leitor USB. Para redisparar a
  // animação em leituras seguidas, alternamos entre duas variantes idênticas (a/b).
  const pulseSlot = pulseKey % 2 === 0 ? "a" : "b";
  const animateVariant = shouldReduceMotion || feedback === "idle" ? "idle" : `${feedback}-${pulseSlot}`;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={inputId}
        className="block text-xs font-medium text-muted-foreground"
      >
        {label}
      </label>

      <m.div
        variants={SCANNER_VARIANTS}
        initial={false}
        animate={animateVariant}
        data-slot="scanner-input"
        data-state={feedback}
        className={cn(
          "relative flex min-h-11 items-center gap-2 rounded-lg border bg-background px-3 transition-colors",
          feedback === "idle" &&
            "border-input focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
          feedback === "success" &&
            "border-expiry-ok-border bg-expiry-ok-bg/40 ring-2 ring-expiry-ok/30",
          feedback === "error" &&
            "border-destructive bg-expiry-expired-bg/30 ring-2 ring-destructive/30",
          disabled && "opacity-60",
        )}
      >
        <Barcode
          className={cn(
            "size-5 shrink-0 transition-colors",
            feedback === "success"
              ? "text-expiry-ok"
              : feedback === "error"
                ? "text-destructive"
                : "text-muted-foreground",
          )}
          aria-hidden="true"
        />

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (feedback !== "idle") {
              setFeedback("idle");
              setErrorMessage(null);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-invalid={feedback === "error"}
          aria-describedby={errorMessage ? errorId : undefined}
          className="h-10 w-full bg-transparent font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus:outline-none tabular"
        />

        {feedback === "success" && (
          <CheckCircle2
            className="size-4 shrink-0 text-expiry-ok"
            aria-label="Código lido com sucesso"
          />
        )}
        {feedback === "error" && (
          <XCircle
            className="size-4 shrink-0 text-destructive"
            aria-label="Código inválido"
          />
        )}

        <button
          type="button"
          disabled={disabled || value.trim().length === 0}
          onClick={() => {
            submitCode(value, "manual");
            inputRef.current?.focus();
          }}
          className="shrink-0 rounded-md bg-secondary px-2.5 py-1.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Confirmar
        </button>
      </m.div>

      {errorMessage && (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
