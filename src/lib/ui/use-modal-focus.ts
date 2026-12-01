"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * Pilha dos modais abertos (ordem de abertura). Só o modal do topo trata Tab/Esc:
 * com Drawer + paleta abertos, Esc fecha só a paleta e o foco volta para o Drawer.
 */
const modalStack: symbol[] = [];

/** true quando há algum modal (Drawer, paleta etc.) aberto que usa este hook. */
export function isAnyModalOpen(): boolean {
  return modalStack.length > 0;
}

function isTopModal(token: symbol): boolean {
  return modalStack[modalStack.length - 1] === token;
}

/** Elementos focáveis por Tab dentro do container, ignorando os ocultos/inertes. */
export function getTabbable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.closest("[hidden], [inert], [aria-hidden='true']"),
  );
}

export interface UseModalFocusOptions {
  open: boolean;
  containerRef: RefObject<HTMLElement | null>;
  /** Chamado ao pressionar Esc. A referência pode mudar a cada render sem reiniciar o ciclo. */
  onClose: () => void;
  /** Elemento que recebe o foco ao abrir. Padrão: primeiro focável do container (ou o próprio container). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Trava a rolagem do body enquanto aberto. Padrão: true. */
  lockScroll?: boolean;
}

/**
 * Ciclo de foco de diálogo modal (WAI-ARIA APG): foco inicial ao abrir, Tab/Shift+Tab
 * contidos no container, Esc fecha e, ao fechar, o foco volta ao elemento de origem.
 * O efeito só depende de `open`; callbacks inline não reiniciam o ciclo.
 */
export function useModalFocus({
  open,
  containerRef,
  onClose,
  initialFocusRef,
  lockScroll = true,
}: UseModalFocusOptions): void {
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  const initialFocusRefRef = useRef(initialFocusRef);
  useLayoutEffect(() => {
    initialFocusRefRef.current = initialFocusRef;
  });

  useEffect(() => {
    if (!open) return;
    const token = Symbol("modal");
    modalStack.push(token);
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const prevOverflow = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = "hidden";

    const focusInitial = () => {
      const container = containerRef.current;
      if (!container) return;
      if (container.contains(document.activeElement)) return;
      const target = initialFocusRefRef.current?.current ?? getTabbable(container)[0] ?? container;
      target.focus();
    };
    focusInitial();
    const rafId = window.requestAnimationFrame(focusInitial);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModal(token)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const container = containerRef.current;
      if (!container) return;
      const tabbable = getTabbable(container);
      if (tabbable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = tabbable[0]!;
      const last = tabbable[tabbable.length - 1]!;
      const active = document.activeElement;
      const inside = container.contains(active);

      if (event.shiftKey) {
        if (!inside || active === first || active === container) {
          event.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", handleKeyDown, true);
      const index = modalStack.lastIndexOf(token);
      if (index !== -1) modalStack.splice(index, 1);
      if (lockScroll) document.body.style.overflow = prevOverflow;
      if (previousFocus && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open, containerRef, lockScroll]);
}
