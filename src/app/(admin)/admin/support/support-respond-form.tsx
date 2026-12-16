import { SupportReplyForm } from '@/features/support/reply-form';
import type { SupportRequestStatus } from '@prisma/client';
export function SupportRespondForm(props: { requestId: string; status: SupportRequestStatus }) {
  return <SupportReplyForm {...props} admin />;
}
