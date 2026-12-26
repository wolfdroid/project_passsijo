# 0008. Retrieval (RAG) for the AI assistant

- **Status:** Deferred, 2 December 2026
- **Related:** D13, developer guide 14
- **Owner:** ML, with Backend for consent and ownership

## Update, 24 December 2026

A small education chatbot now exists (`backend/src/modules/education/`): the Gemini API answers from the Markdown files in `backend/education-content/` and, since 26 December 2026, from the lessons that research publishers write on published, public `EDUCATION` versions (`BNS_DOCUMENT_CHUNK`, without embeddings). It has no retrieval step: all lessons together are a few thousand tokens, so every question gets all of them (since 26 December 2026; before that a keyword search picked three). It needs retrieval again when the lessons no longer fit in 60,000 characters; lessons beyond that are held back. It reads no research PDFs or portfolio data, and stores no questions. The assistant over research and portfolio data described below stays deferred.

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
