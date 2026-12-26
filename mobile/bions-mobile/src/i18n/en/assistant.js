export const assistantTexts = {
  assistantTitle: 'AI learning assistant',
  assistantText: 'Ask about investing basics and the simulator rules. Every answer shows its sources.',
  assistantOpen: 'Ask the assistant',
  assistantLead:
    'Hi! Ask anything about the BIONS simulator and our learning material. The AI only answers from approved material and shows its sources.',
  assistantQuestion: 'Your question',
  assistantPrivacy:
    "Do not write passwords, account numbers or personal data. This chat is processed by Google's AI service (Gemini).",
  assistantTooShort: 'Write at least 2 characters.',
  assistantAsk: 'Ask',
  assistantAsking: 'Looking for an answer…',
  assistantSamplesTitle: 'Sample questions',
  assistantSamples: [
    'What is 1 lot?',
    'Why is my order still queued?',
    'When can I sell shares I just bought?',
    'What are the transaction fees?',
  ],
  assistantSources: 'Sources of this answer',
  assistantSourceVersion: (title, version) => `${title}, version ${version}`,
  assistantPublisher: (name) => `Publisher: ${name}`,
  assistantOpenSource: 'Open the original source',
  assistantLimit: 'You have reached the limit of questions for today. You can ask again from 00:00 WIB (Jakarta time).',
  assistantPaused: 'The assistant is paused for now. Try again later.',
  assistantFailed:
    'The assistant could not answer. Your question is still in the box; try again in a moment.',
};
