import { AdminEditProfilePage } from '@/features/profiles/admin-edit-page';
export default async function EditMentorPage({ params }: { params: Promise<{ id: string }> }) {
  return <AdminEditProfilePage kind="mentor" id={(await params).id} />;
}
