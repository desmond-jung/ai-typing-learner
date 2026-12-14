import { AlertDialog } from '@astryxdesign/core/AlertDialog';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  /** What will happen, in plain words. */
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
}

/** Ask before something that can't be undone. The confirm button is red; Escape and Cancel keep things as they are. */
export function ConfirmDialog({ isOpen, onClose, title, description, confirmLabel, cancelLabel = 'Keep it', onConfirm }: Props) {
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      actionLabel={confirmLabel}
      cancelLabel={cancelLabel}
      onAction={onConfirm}
    />
  );
}
