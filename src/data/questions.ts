import type { Section, Question } from '../types';
import rawMarkdown from '../../nodejs-senior-interview-prep.md?raw';

function parseMarkdown(raw: string): Section[] {
  const lines = raw.split('\n');
  const sections: Section[] = [];
  let currentSection: Section | null = null;
  let currentQuestion: Question | null = null;
  let answerLines: string[] = [];
  let sectionCounter = 0;

  for (const line of lines) {
    // Match numbered sections: ## 1. Node.js Core Internals
    const numberedSectionMatch = line.match(/^## (\d+)\. (.+)$/);
    if (numberedSectionMatch) {
      if (currentQuestion && currentSection) {
        currentQuestion.answerMarkdown = answerLines.join('\n').trim();
        currentSection.questions.push(currentQuestion);
      }
      if (currentSection) {
        sections.push(currentSection);
      }
      sectionCounter = parseInt(numberedSectionMatch[1]);
      currentSection = {
        id: sectionCounter,
        title: numberedSectionMatch[2],
        questions: [],
      };
      currentQuestion = null;
      answerLines = [];
      continue;
    }

    // Match Quick-Fire section: ## Quick-Fire Questions (Commonly Asked)
    const quickFireMatch = line.match(/^## Quick-Fire Questions/);
    if (quickFireMatch) {
      if (currentQuestion && currentSection) {
        currentQuestion.answerMarkdown = answerLines.join('\n').trim();
        currentSection.questions.push(currentQuestion);
      }
      if (currentSection) {
        sections.push(currentSection);
      }
      sectionCounter++;
      currentSection = {
        id: sectionCounter,
        title: 'Quick-Fire Questions',
        questions: [],
      };
      currentQuestion = null;
      answerLines = [];
      continue;
    }

    // Match numbered questions: ### Q1: What is...
    const numberedQuestionMatch = line.match(/^### Q\d+: (.+)$/);
    if (numberedQuestionMatch && currentSection) {
      if (currentQuestion) {
        currentQuestion.answerMarkdown = answerLines.join('\n').trim();
        currentSection.questions.push(currentQuestion);
      }
      const qIndex = currentSection.questions.length + 1;
      currentQuestion = {
        id: `${currentSection.id}-${qIndex}`,
        sectionId: currentSection.id,
        question: numberedQuestionMatch[1],
        answerMarkdown: '',
      };
      answerLines = [];
      continue;
    }

    // Match quick-fire questions: ### What is middleware in Express?
    const quickFireQuestionMatch = line.match(/^### (.+\?)$/);
    if (quickFireQuestionMatch && currentSection && currentSection.title === 'Quick-Fire Questions') {
      if (currentQuestion) {
        currentQuestion.answerMarkdown = answerLines.join('\n').trim();
        currentSection.questions.push(currentQuestion);
      }
      const qIndex = currentSection.questions.length + 1;
      currentQuestion = {
        id: `${currentSection.id}-${qIndex}`,
        sectionId: currentSection.id,
        question: quickFireQuestionMatch[1],
        answerMarkdown: '',
      };
      answerLines = [];
      continue;
    }

    // Skip standalone --- separators when not inside a question
    if (line.match(/^---\s*$/) && !currentQuestion) continue;

    // Collect answer lines
    if (currentQuestion) {
      answerLines.push(line);
    }
  }

  // Push the last question and section
  if (currentQuestion && currentSection) {
    currentQuestion.answerMarkdown = answerLines.join('\n').trim();
    currentSection.questions.push(currentQuestion);
  }
  if (currentSection) sections.push(currentSection);

  return sections;
}

export const sections: Section[] = parseMarkdown(rawMarkdown);

export const allQuestions: Question[] = sections.flatMap((s) => s.questions);

export const totalQuestions = allQuestions.length;
