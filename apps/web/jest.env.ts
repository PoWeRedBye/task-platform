// Fixed build-time configuration for every test file, so tests never depend on a developer's
// .env.local. The API URL has a trailing slash on purpose: the client must not send "//tasks".
process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com/';
process.env.NEXT_PUBLIC_COGNITO_DOMAIN = 'https://tp-auth.auth.eu-north-1.amazoncognito.com';
process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = 'client123';
process.env.NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED = 'false';
