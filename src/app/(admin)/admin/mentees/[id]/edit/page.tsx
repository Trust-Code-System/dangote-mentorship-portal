import { AdminEditProfilePage } from '@/features/profiles/admin-edit-page';
export default async function EditMenteePage({ params }: { params: Promise<{ id: string }> }) {
  return <AdminEditProfilePage kind="mentee" id={(await params).id} />;
}
