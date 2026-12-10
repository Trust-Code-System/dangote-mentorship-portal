'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Trash2 } from 'lucide-react';
import { deleteGoalDraft } from '@/features/goals/actions';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';

export function DeleteGoalDraft({
  goalId,
  title,
  updatedAt,
}: {
  goalId: string;
  title: string;
  updatedAt: string;
}) {
  const t = useTranslations('goals');
  const tc = useTranslations('common');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const cancelRef = useRef<HTMLButtonElement>(null);

  function remove() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const form = new FormData();
        form.set('goalId', goalId);
        form.set('confirmed', 'true');
        form.set('expectedUpdatedAt', updatedAt);
        const result = await deleteGoalDraft(form);
        if (!result.ok) {
          setError(result.error.message);
          return;
        }
        setOpen(false);
        toast({ title: t('draftDeleted') });
        router.refresh();
      } catch {
        setError(t('deleteDraftFailure'));
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) setError(null);
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="text-risk hover:text-risk w-full sm:w-auto"
        >
          <Trash2 aria-hidden="true" /> {t('deleteDraft')}
        </Button>
      </DialogTrigger>
      <DialogContent
        role="alertdialog"
        aria-busy={pending}
        className="[&>button]:hidden"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('deleteDraftTitle')}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            {t('deleteDraftDescription', { title })}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            ref={cancelRef}
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            {tc('cancel')}
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={remove}>
            {pending ? t('deletingDraft') : t('confirmDeleteDraft')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
