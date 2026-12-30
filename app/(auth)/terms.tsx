import { LegalDocument } from '@/components/LegalDocument';
import { TERMS_SECTIONS } from '@/constants/legal';

export default function AuthTermsScreen() {
  return (
    <LegalDocument
      title="Terms of use"
      sections={TERMS_SECTIONS}
      testID="terms-screen"
      backTestID="terms-back"
      backHref="/"
    />
  );
}
