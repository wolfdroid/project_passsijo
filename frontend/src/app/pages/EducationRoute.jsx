import { EducationPage } from '../../features/education/EducationPage.jsx';
import { useAskQuestion } from '../../features/education/useAskQuestion.js';
import { isAiEnabled } from '../../services/educationApi.js';
import { NotFoundPage } from './NotFoundPage.jsx';

/** Route element of /app/education: the learning assistant, or "not found" in a build that does not switch it on. */
export function EducationRoute() {
  const assistant = useAskQuestion();
  return isAiEnabled() ? <EducationPage assistant={assistant} /> : <NotFoundPage />;
}
