/**
 * Yes/No dialog that any page can await: `if (!(await confirmDialog({ title, lines }))) return;`
 * The dialog itself is drawn by <ConfirmHost /> (mounted once in the shell).
 */
export interface ConfirmOptions {
  title: string;
  /** One line per entry (for example the changes that are about to be saved). */
  lines?: string[];
  yes?: string;
  no?: string;
  /** Red button for deletions. */
  danger?: boolean;
}
export interface ConfirmRequest extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

export const CONFIRM_EVENT = 'ma-confirm';

export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent<ConfirmRequest>(CONFIRM_EVENT, { detail: { ...o, resolve } }));
  });
}
