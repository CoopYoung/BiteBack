import { LegalDocument } from '@/components/LegalDocument';
import { PRIVACY_SECTIONS } from '@/constants/legal';

export default function AuthPrivacyScreen() {
  return (
    <LegalDocument
      title="Privacy policy"
      sections={PRIVACY_SECTIONS}
      testID="privacy-screen"
      backTestID="privacy-back"
      backHref="/"
    />
  );
}
