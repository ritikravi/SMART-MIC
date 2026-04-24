# Requirements Document

## Introduction

LectureAI currently captures and analyzes lectures with strong AI-powered insights (summaries, flashcards, quizzes, mind maps, etc.) and supports multiple recording sources (web mic, ESP32, Raspberry Pi). This document defines the NEW features required to evolve LectureAI into a complete end-to-end student learning companion — covering the full student lifecycle: study planning, doubt resolution, progress tracking, peer collaboration, and exam preparation. All existing features remain intact.

---

## Glossary

- **Platform**: The upgraded LectureAI web application (Node.js + Express + MongoDB + EJS)
- **Student**: The primary user of the Platform
- **Lecture**: An existing audio recording processed by the Platform
- **Study_Planner**: The module responsible for scheduling and tracking study sessions
- **Doubt_Engine**: The AI-powered module that answers student questions about lecture content
- **Progress_Tracker**: The module that aggregates and visualizes learning metrics
- **Collaboration_Hub**: The module enabling peer-to-peer study group features
- **Exam_Coach**: The module providing exam-focused preparation tools
- **AI_Tutor**: The Groq LLaMA AI instance used for conversational and generative tasks
- **Subject**: A topic category already supported by the Platform (Mathematics, Physics, etc.)
- **Session**: A timed study period tracked by the Study_Planner
- **Streak**: A consecutive-day study activity counter maintained by the Progress_Tracker
- **Deck**: A named collection of flashcards managed independently of a single Lecture
- **Room**: A shared Collaboration_Hub space for a group of Students
- **Syllabus**: A structured list of topics a Student intends to cover for a Subject

---

## Requirements

### Requirement 1: AI Doubt Solver (Ask-Anything Chat)

**User Story:** As a student, I want to ask follow-up questions about any lecture I have recorded, so that I can resolve doubts without waiting for the next class.

#### Acceptance Criteria

1. WHEN a Student opens a processed Lecture, THE Doubt_Engine SHALL display a persistent chat panel on the lecture results page.
2. WHEN a Student submits a question in the chat panel, THE Doubt_Engine SHALL send the question along with the Lecture transcript as context to the AI_Tutor and return an answer within 10 seconds.
3. WHEN the AI_Tutor response is received, THE Doubt_Engine SHALL render the answer with markdown formatting (bold, code blocks, bullet lists) preserved.
4. THE Doubt_Engine SHALL retain the full conversation history for a Lecture within the same browser session.
5. IF the Lecture transcript is empty or the Lecture status is not "done", THEN THE Doubt_Engine SHALL display an informational message stating that AI chat requires a processed lecture.
6. WHEN a Student asks a question that references a formula or code snippet, THE Doubt_Engine SHALL render the AI_Tutor response with syntax-highlighted code blocks.

---

### Requirement 2: Smart Study Planner

**User Story:** As a student, I want to plan and schedule my study sessions around my lectures and subjects, so that I can stay organized and avoid last-minute cramming.

#### Acceptance Criteria

1. THE Study_Planner SHALL provide a weekly calendar view showing scheduled Sessions per Subject.
2. WHEN a Student creates a Session, THE Study_Planner SHALL record the Subject, planned start time, planned duration in minutes, and an optional goal description.
3. WHEN the current time matches a Session's planned start time, THE Platform SHALL display a browser notification reminding the Student to begin the Session.
4. WHEN a Student marks a Session as complete, THE Study_Planner SHALL record the actual duration and update the Student's Progress_Tracker data.
5. THE Study_Planner SHALL suggest Sessions automatically by distributing unreviewed Lectures across the next 7 days, assigning one Lecture per suggested Session.
6. IF a Student has not completed any Session in the past 48 hours, THEN THE Study_Planner SHALL display a nudge banner on the dashboard.
7. THE Study_Planner SHALL allow a Student to set a daily study goal in minutes and display progress toward that goal each day.

---

### Requirement 3: Syllabus & Topic Coverage Tracker

**User Story:** As a student, I want to track which topics from my syllabus I have already covered in lectures, so that I can identify gaps before an exam.

#### Acceptance Criteria

1. THE Platform SHALL allow a Student to create a Syllabus for any Subject by entering a list of topics.
2. WHEN a Lecture is processed, THE AI_Tutor SHALL compare the Lecture's key concepts against all active Syllabi for the matching Subject and mark covered topics automatically.
3. THE Platform SHALL display a Syllabus coverage percentage for each Subject, calculated as (covered topics / total topics) × 100, rounded to the nearest integer.
4. WHEN a Student views a Syllabus, THE Platform SHALL visually distinguish covered topics, partially covered topics, and uncovered topics using distinct color indicators.
5. THE Platform SHALL list uncovered Syllabus topics and display them as a prioritized study checklist.
6. IF a Syllabus has 0 topics, THEN THE Platform SHALL prevent saving it and display a validation error.

---

### Requirement 4: Spaced Repetition Flashcard System

**User Story:** As a student, I want to review flashcards using a spaced repetition schedule, so that I retain information more effectively over time.

#### Acceptance Criteria

1. THE Platform SHALL allow a Student to add any Lecture's AI-generated flashcards to a named Deck.
2. THE Platform SHALL allow a Student to create custom flashcards manually and add them to any Deck.
3. WHEN a Student reviews a flashcard, THE Platform SHALL present the question side first and reveal the answer only when the Student requests it.
4. WHEN a Student rates a flashcard as "Easy", "Medium", or "Hard" after reviewing it, THE Platform SHALL schedule the next review using the SM-2 spaced repetition algorithm intervals (Easy: +4 days, Medium: +2 days, Hard: +1 day).
5. THE Platform SHALL display the count of flashcards due for review today on the dashboard.
6. WHEN all due flashcards in a Deck have been reviewed in a session, THE Platform SHALL display a completion message with the next scheduled review date.
7. THE Platform SHALL persist flashcard review history and scheduling data in MongoDB per Student session (identified by browser localStorage UUID until user accounts are added).

---

### Requirement 5: Adaptive Quiz & Exam Coach

**User Story:** As a student, I want to take adaptive practice exams that focus on my weak areas, so that I can prepare efficiently for upcoming tests.

#### Acceptance Criteria

1. THE Exam_Coach SHALL allow a Student to start a Practice Exam by selecting one or more Subjects or specific Lectures as the question source.
2. WHEN a Practice Exam is started, THE Exam_Coach SHALL assemble a question set by prioritizing quiz questions from Lectures where the Student previously answered incorrectly.
3. THE Exam_Coach SHALL support timed exam mode where the Student sets a time limit in minutes and THE Platform counts down visibly.
4. WHEN a Student submits an answer, THE Exam_Coach SHALL immediately indicate whether the answer is correct and display the correct answer with a brief AI-generated explanation.
5. WHEN a Practice Exam is completed, THE Exam_Coach SHALL display a results summary showing score percentage, time taken, and a breakdown of correct vs. incorrect answers by topic.
6. THE Exam_Coach SHALL maintain a per-topic accuracy history and display a weak-topics list showing topics where the Student's accuracy is below 60%.
7. IF a Student exits a Practice Exam before completion, THEN THE Exam_Coach SHALL save the partial attempt and allow the Student to resume it within 24 hours.

---

### Requirement 6: Progress Dashboard & Learning Analytics

**User Story:** As a student, I want to see visual analytics of my learning activity, so that I can understand my study habits and improve them.

#### Acceptance Criteria

1. THE Progress_Tracker SHALL display a heatmap of daily study activity for the past 90 days, similar to a GitHub contribution graph.
2. THE Progress_Tracker SHALL display the Student's current Streak in days and the longest Streak achieved.
3. THE Progress_Tracker SHALL show total lectures processed, total study time logged, total flashcards reviewed, and total quiz questions answered as summary counters.
4. THE Progress_Tracker SHALL display a per-Subject breakdown chart showing the number of Lectures and average quiz score for each Subject.
5. WHEN a Student's Streak reaches 7, 30, or 100 days, THE Platform SHALL display a congratulatory badge notification.
6. THE Progress_Tracker SHALL display a weekly study time bar chart comparing planned vs. actual study time for the past 4 weeks.
7. THE Progress_Tracker SHALL be accessible from the main navigation and update in real time as Sessions are completed.

---

### Requirement 7: Collaborative Study Rooms

**User Story:** As a student, I want to share lecture notes and study materials with classmates, so that we can learn together and fill each other's knowledge gaps.

#### Acceptance Criteria

1. THE Collaboration_Hub SHALL allow a Student to create a Room with a name and an optional access code.
2. WHEN a Student shares a Room access code with peers, THE Collaboration_Hub SHALL allow other Students to join the Room by entering the code.
3. WHEN a Student joins a Room, THE Collaboration_Hub SHALL display all Lectures shared to that Room, including their summaries and key concepts.
4. THE Collaboration_Hub SHALL allow any Room member to share a processed Lecture into the Room, making its summary, key concepts, and flashcards visible to all members.
5. THE Collaboration_Hub SHALL provide a shared notes area per Room where any member can add, edit, or delete text notes, with changes visible to all members within 2 seconds via Socket.io.
6. IF a Student attempts to join a Room with an incorrect access code, THEN THE Collaboration_Hub SHALL display an error message and deny entry.
7. THE Collaboration_Hub SHALL display the count of active members currently viewing the Room.

---

### Requirement 8: AI-Powered Notes Enhancement

**User Story:** As a student, I want the AI to help me improve and expand my personal notes, so that my notes become more comprehensive study material.

#### Acceptance Criteria

1. THE Platform SHALL provide an enhanced notes editor on each Lecture results page that supports markdown formatting.
2. WHEN a Student clicks "Enhance with AI", THE AI_Tutor SHALL expand the Student's existing notes by adding relevant details from the Lecture transcript, returning the enhanced version within 15 seconds.
3. WHEN a Student clicks "Generate Study Notes", THE AI_Tutor SHALL produce structured notes from the Lecture transcript in a format containing: overview, key points, examples, and summary.
4. THE Platform SHALL allow a Student to export notes for any Lecture as a formatted PDF containing the title, subject, date, AI summary, and the Student's notes.
5. WHEN a Student saves notes, THE Platform SHALL persist the notes to MongoDB and confirm the save with a toast notification.
6. THE Platform SHALL allow a Student to search across all personal notes using a keyword, returning matching Lectures ranked by relevance.

---

### Requirement 9: Multi-Language AI Support

**User Story:** As a student who studies in a regional language, I want the AI to generate summaries and insights in my preferred language, so that I can understand the content better.

#### Acceptance Criteria

1. THE Platform SHALL allow a Student to select an output language for AI-generated content, independent of the recording language already supported.
2. WHEN a Lecture is processed and an output language other than English is selected, THE AI_Tutor SHALL generate the summary, key concepts, glossary, and action items in the selected output language.
3. THE Platform SHALL support the following output languages: English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Urdu, and Arabic.
4. WHEN the output language is set to a right-to-left language (Urdu or Arabic), THE Platform SHALL apply right-to-left text direction to AI-generated content sections.
5. IF the AI_Tutor fails to generate content in the requested output language, THEN THE Platform SHALL fall back to English and display a warning message to the Student.

---

### Requirement 10: Smart Revision Reminders & Notification System

**User Story:** As a student, I want to receive timely reminders to revise lectures and review flashcards, so that I don't forget material I've already studied.

#### Acceptance Criteria

1. THE Platform SHALL allow a Student to enable browser-based push notifications from the settings page.
2. WHEN a Lecture has not been reviewed (via quiz or flashcard) for more than 7 days, THE Platform SHALL queue a revision reminder notification for that Lecture.
3. THE Platform SHALL send a daily digest notification at a Student-configured time, listing the flashcard Decks due for review that day.
4. WHEN a Student dismisses a reminder, THE Platform SHALL not re-queue the same reminder for 24 hours.
5. THE Platform SHALL display an in-app notification bell icon in the navigation bar showing the count of unread reminders.
6. WHEN a Student clicks a notification, THE Platform SHALL navigate directly to the relevant Lecture or Deck.

---

### Requirement 11: Lecture Comparison & Cross-Reference

**User Story:** As a student, I want to compare two lectures on the same subject, so that I can see how topics connect and evolve across different classes.

#### Acceptance Criteria

1. THE Platform SHALL allow a Student to select exactly two processed Lectures for comparison.
2. WHEN a comparison is initiated, THE AI_Tutor SHALL identify shared topics, concepts unique to each Lecture, and contradictions or updates between the two Lectures, returning results within 15 seconds.
3. THE Platform SHALL display the comparison result in a side-by-side layout with three sections: shared topics, unique to Lecture A, and unique to Lecture B.
4. THE Platform SHALL allow a Student to save a comparison result and access it from the Lecture results page of either compared Lecture.
5. IF either selected Lecture does not have a transcript, THEN THE Platform SHALL display an error and prevent the comparison.

---

### Requirement 12: Offline-Ready Progressive Web App (PWA)

**User Story:** As a student with unreliable internet, I want to access my lecture summaries and flashcards offline, so that I can study anywhere.

#### Acceptance Criteria

1. THE Platform SHALL be installable as a Progressive Web App on Android and desktop Chrome browsers by providing a valid Web App Manifest.
2. WHEN a Student views a processed Lecture while online, THE Platform SHALL cache the Lecture's summary, key concepts, flashcards, and quiz data in the browser using a Service Worker.
3. WHILE the Student's device is offline, THE Platform SHALL serve cached Lecture content and display an offline indicator banner.
4. WHEN the Student's device reconnects to the internet, THE Platform SHALL automatically sync any notes saved offline to MongoDB and remove the offline indicator.
5. THE Platform SHALL cache the most recently viewed 20 Lectures for offline access.
6. IF a Student attempts to use a feature that requires a network connection while offline (e.g., AI chat, new recording), THEN THE Platform SHALL display a clear message stating the feature requires an internet connection.
