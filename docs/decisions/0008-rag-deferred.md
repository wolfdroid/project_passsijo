# 0008. Retrieval (RAG) for the AI assistant

- **Status:** Deferred, 2 December 2026
- **Related:** D13, developer guide 14
- **Owner:** ML, with Backend for consent and ownership

## Update, 24 December 2026

A small education chatbot now exists (`backend/src/modules/education/`): the Gemini API answers from the Markdown files in `backend/education-content/` and, since 26 December 2026, from the lessons that research publishers write on published, public `EDUCATION` versions (`BNS_DOCUMENT_CHUNK`, without embeddings). It has no retrieval step: all lessons together (234 since 28 December 2026) take about 97,000 of the 120,000 characters that fit, so every question gets all of them (since 26 December 2026; before that a keyword search picked three). That is about 30,000 tokens a question, which counts against the tokens a minute that Google allows. It needs retrieval again when the lessons no longer fit in 120,000 characters; lessons beyond that are held back. It reads no research PDFs or portfolio data, and stores no questions. The assistant over research and portfolio data described below stays deferred.

## What differs from the AI guide

The team's guide is [`Passijo-AI-Development-Guide-v0.5.md`](../../backend/docs/Passijo-AI-Development-Guide-v0.5.md), with an [offline edition](../../backend/docs/Passijo-AI-Development-Guide-v0.5-offline.md) that runs Qwen locally. The chatbot was built before it, and on 26 December 2026 we decided to keep it as one natural chat with Gemini. The evaluation, the `EDUCATION` switch, the approval and the limits follow it; these parts do not:

| The guide says | Built instead | Why |
| --- | --- | --- |
| OpenAI, or Qwen in the offline edition (8) | Gemini | Decided: it is already built, and another provider would need a new adapter, evaluation and privacy review. |
| Two modes: `SEARCH` shows passages without a model, `EXPLAIN` adds a written answer (1.1, 10) | One chat that always uses the model; statuses `ANSWERED`, `CHAT`, `NOT_FOUND` and `OUT_OF_SCOPE`. `backend/docs/openapi.yaml` is the contract. | Decided: a natural conversation. |
| No earlier turns in a request (1.2) | The app sends the last questions and answers along; the server stores nothing | Decided: follow-up questions have to work. |
| Oracle Text search over a new table `BNS_EDU_CHUNK` (4, 6) | Every approved lesson goes along with each question, from git and from `BNS_DOCUMENT_CHUNK` | They fit in one request, so there is nothing to search. |
| A separate `EDUCATION_GENERATION` switch and approval (7.1) | One switch and one approval | Without a search mode there is nothing left to show when the model is off. |
| Shared environments, so also `TEST`, answer nothing without an approval (7.1) | Only `PAPER_PROD` | A model has to run somewhere before it is approved. |
| A changed corpus needs a new evaluation (EDU-34) | Only a changed model, prompt or refusal rule does; the prompt version is a hash, so this cannot be skipped | Staff publish lessons with a second person's approval, and the assistant would stop after each one. |
| A generation limit of 10 a day and a daily budget in money (7.2, 9) | 20 questions a day per user and 300 for all users together (since 28 December 2026); each costs at most two calls of a fixed maximum size | A cap in questions needs no price list. |
| `429 TOO_MANY_REQUESTS` for both limits (9.1) | `TOO_MANY_QUESTIONS` for the daily limit | The app can say when to come back. |
| A reviewer checks every claim against the source (11.2, 11.3) | The evaluation checks the status and the cited lesson only | The texts of the answers are not stored. The reviewer has to ask the questions in the app before approving. |

Still open besides that: the team has to confirm the targets (`THRESHOLDS` in `education.evaluation.js` holds the guide's proposals: 22 of 25, 10 of 10 and 10 of 10), run the evaluation, and close the review of what the provider receives ([0010](0010-retention-privacy-open.md)).

## Context

The guide's AI assistant (section 14) answers from research documents and, with consent, the user's own portfolio. It needs a retrieval method: Oracle vector search or an evaluated keyword search.

## Decision

- The team builds RAG later. No vector store and no AI routes are built now.
- The schema is ready for it: `BNS_DOCUMENT_CHUNK` keeps the chunk text, `embedding_model` and `embedding_ref`. The Oracle database (26ai) has a `VECTOR` type if that path is chosen.

## To decide before building

- Oracle `VECTOR` or keyword search, and how results are evaluated.
- The embedding model, its dimension, and the chunk version, and how to re-index when one changes.
- Which sources may be used: PUBLIC research only, or ENTITLED research too, with an access check per user.
- How portfolio data is used: only with an active consent, checked at the time of each request.
- Which provider receives the text, and what is logged (see [0010](0010-retention-privacy-open.md)).

## Evidence

- `database_template/docs/keputusan-backend.md` (decision 9)
