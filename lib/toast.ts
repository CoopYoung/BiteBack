export type ToastKind = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  title: string;
  body?: string;
}

type Listener = (toasts: ToastMessage[]) => void;

const MAX_TOASTS = 3;
let toasts: ToastMessage[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function emit(): void {
  const snapshot = toasts.slice();
  listeners.forEach((listener) => listener(snapshot));
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  listener(toasts.slice());
  return () => {
    listeners.delete(listener);
  };
}

export function getToasts(): ToastMessage[] {
  return toasts.slice();
}

export function showToast(kind: ToastKind, title: string, body?: string): string {
  const id = `toast-${nextId}`;
  nextId += 1;
  const next: ToastMessage = { id, kind, title, body };
  toasts = [...toasts, next].slice(-MAX_TOASTS);
  emit();
  return id;
}

export function dismissToast(id: string): void {
  const next = toasts.filter((toast) => toast.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

export function resetToasts(): void {
  toasts = [];
  nextId = 1;
  emit();
}
