# Security

- Public signup assigns the attendee role on the server and ignores any client-supplied role.
- Provision the first organizer through the local operator command. Do not add a public organizer-creation or role-promotion endpoint.
- Organizers may authorize staff only for events they own. Staff access is limited to assigned events.
- Keep authentication and ticket-token secrets separate, private, and out of Git. Never publish passwords, tokens, personal data, or database files.
- Preserve ticket-token signature checks, atomic check-in, rate limits, and the restrictive security headers when changing the application.
- Before public deployment, use HTTPS, protect the database and operator environment, and review proxy and rate-limit configuration.
