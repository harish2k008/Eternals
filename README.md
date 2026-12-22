# Eternals

**AI-Powered Document Intelligence & Verification Platform**

Eternals is an intelligent document management and verification platform designed to automate document processing, extract structured information, identify inconsistencies and support reliable human verification.

## Overview

Eternals combines OCR, AI-powered information extraction and rule-based validation to simplify document verification.

Users can upload documents, extract important information, identify potential issues and review documents through a centralized verification workflow.

## Key Features

- **Document Upload:** Upload and manage supported document formats.
- **AI-Powered Extraction:** Extract structured information using Google Gemini.
- **OCR Processing:** Extract text from scanned documents and images using Tesseract.js.
- **Sensitive Data Masking:** Protect sensitive identifiers such as Aadhaar numbers in displayed information.
- **Duplicate Detection:** Identify identical uploaded files using SHA-256 hashing.
- **Intelligent Validation:** Validate extracted fields and invoice calculations.
- **Human Verification:** Escalate documents with missing fields, conflicting information or unreliable extraction for manual review.
- **Document Preview:** Preview uploaded documents and compare them with extracted information.
- **Analytics:** Monitor document processing and verification statistics.
- **Export:** Export document information into supported formats.
- **Authentication:** Secure application access through the existing authentication system.

## Technology Stack

### Frontend
- React
- TypeScript
- Vite
- Tailwind CSS

### Backend
- Node.js
- Express.js
- TypeScript
- Prisma ORM

### Database
- PostgreSQL

### AI & Document Processing
- Google Gemini API
- Tesseract.js
- OpenCV / Python image-processing utilities
- pdf-parse
- Mammoth

### Development Tools
- Git & GitHub
- npm

## Architecture

```text
                 ETERNALS
                    |
              React Frontend
                    |
                REST APIs
                    |
             Express Backend
                    |
        Document Processing Pipeline
                    |
        +-----------+-----------+
        |           |           |
       OCR       Gemini      Validation
        |           |           |
        +-----------+-----------+
                    |
             Prisma ORM
                    |
               PostgreSQL
                    |
          Verification Workflow
             /           \
      Auto Verification  Human Review
             \           /
             Final Results
```

## Getting Started

### Prerequisites

- Node.js and npm
- PostgreSQL
- Google Gemini API key

### 1. Clone the repository

```bash
git clone https://github.com/harish2k008/Eternals.git
cd Eternals
```

### 2. Backend setup

```bash
cd backend
npm install
```

Configure the backend environment variables using the provided `.env.example` file. Set your database connection and Gemini API credentials locally.

Run the database migrations using the project's configured Prisma workflow.

Start the backend:

```bash
npm run dev
```

### 3. Frontend setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL displayed by Vite in your terminal.

## Document Verification Workflow

1. Upload a document.
2. Extract text and structured information.
3. Process the extracted information using AI.
4. Validate required fields and document-specific rules.
5. Automatically verify documents that satisfy the configured checks.
6. Send documents requiring attention to Human Verification.
7. Review the original document alongside extracted information.
8. Record the review decision and view the final verification result.

## Security Considerations

- Sensitive identifiers should be masked in user-facing displays.
- Original uploaded documents should be protected through access controls.
- API credentials must be stored in environment variables and never committed to GitHub.
- Duplicate detection uses SHA-256 file hashing.
- Human verification decisions should be recorded through the application's existing review and audit mechanisms.

## Project Structure

```text
Eternals/
├── backend/
│   ├── prisma/
│   ├── scripts/
│   ├── src/
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── repositories/
│   │   ├── routes/
│   │   ├── services/
│   │   ├── types/
│   │   └── utils/
│   └── tests/
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── pages/
│   │   ├── routes/
│   │   ├── services/
│   │   └── utils/
│   └── index.html
│
└── README.md
```

## License

Add an appropriate license before distributing or reusing this project.