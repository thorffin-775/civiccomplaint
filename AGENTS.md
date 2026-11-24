# AGENTS.md — Civic Complaint Management System

## 1. Project Overview
This is an academic capstone project for a Civic Complaint Management System.

Existing technology stack:
- Frontend: HTML, CSS, Vanilla JavaScript, Tailwind CSS
- Backend: Node.js, Express.js
- Database: MongoDB with Mongoose
- Maps: Google Maps API
- ML Service: Python Flask REST API
- AI Chatbot: Gemini API

The objective is to make the existing application stable, functional, and ready for a live academic demonstration.

## 2. Critical Development Rules
- Always inspect the existing code before modifying it.
- Preserve the current architecture and technology stack.
- Do not rewrite the application from scratch.
- Do not remove or break existing working features.
- Avoid unnecessary dependencies and major architectural changes.
- Maintain compatibility with existing API routes, request/response formats, and database schemas.
- Make small, focused, incremental changes.
- Explain significant changes and their purpose.

## 3. Complaint Registration Workflow

The complaint registration workflow is critical. Preserve these requirements:

### General Workflow
- Maintain correct complaint status transitions.
- Ensure citizen and official dashboards display consistent complaint information.
- Preserve existing complaint history and uploaded evidence.

## 4. Authentication and Authorization
- Preserve existing authentication functionality.
- Enforce role-based access control on backend routes.
- Citizens must not access administrator/official-only APIs.
- Do not rely solely on frontend route protection.
- Validate authentication tokens and handle expired sessions correctly.
- Prevent unauthorized complaint approval, rejection, or modification.

## 5. MongoDB and Data Integrity
- Inspect existing Mongoose schemas before changing them.
- Preserve existing database records.
- Avoid destructive database operations.
- Do not drop collections or reset the database.
- Prevent duplicate complaint IDs.
- Use appropriate validation and indexes where necessary.
- Handle database connection failures gracefully.

## 6. Google Maps and Geolocation
- Preserve existing Google Maps integration.
- Ensure complaint markers use the correct latitude and longitude.
- Handle missing or invalid coordinates.
- Do not hardcode user locations or fallback coordinates.

## 7. Python Flask ML Service
- Preserve the existing Flask service and its API contract.
- Validate image inputs before sending them to the ML service.
- Handle timeouts, invalid responses, and service unavailability.
- An ML service failure must not crash the main Express backend.
- Do not modify model behavior without understanding its existing implementation.

## 8. Gemini AI Chatbot
- Preserve existing Gemini API integration.
- Never expose API keys in frontend code.
- Handle API errors, rate limits, and timeouts.
- Do not give the chatbot unrestricted database access.
- Validate and restrict any database operations initiated through chatbot functionality.
- Treat user prompts and retrieved database content as untrusted input.

## 9. Security
- Never hardcode API keys, passwords, database credentials, or JWT secrets.
- Keep sensitive configuration in environment variables.
- Validate and sanitize user input.
- Prevent NoSQL injection and stored/reflected XSS.
- Validate uploaded file types, sizes, and content.
- Enforce authorization on sensitive backend operations.
- Do not weaken existing security controls to make functionality work.

## 10. Testing Requirements
After every logical change:
- Run relevant tests.
- Check backend startup.
- Check frontend functionality.
- Check API request and response compatibility.
- Check database operations where applicable.
- Check error handling and edge cases.

Prioritize testing:
1. Registration and login.
2. Citizen and official authorization.
3. Complaint submission and verification.
4.  complaint ID generation.
5. Official approval workflow.
6. Google Maps and geolocation.
7. Flask ML integration.
8. Gemini chatbot.
9. Dashboard synchronization.

If a service or test cannot be executed, clearly report it instead of claiming it passed.

## 11. Change Management
- Before modifying files, identify the affected components.
- Avoid unrelated changes.
- Do not delete files unless explicitly justified and approved.
- Do not perform destructive database migrations.
- Do not overwrite environment files.
- Preserve existing functionality and UI unless a change is necessary.
- Review all modifications for regressions.

## 12. Final Reporting
After completing a task, report:
- Files inspected.
- Files modified.
- Bugs identified.
- Fixes implemented.
- Tests executed and their actual results.
- Remaining issues.
- Any functionality that still requires manual verification.

## Primary Objective
Make the existing Civic Complaint Management System reliable for a live academic demonstration without breaking its current working features.