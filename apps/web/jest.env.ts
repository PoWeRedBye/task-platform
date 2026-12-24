// Fixed build-time configuration for every test file, so tests never depend on a developer's
// .env.local. The API URL has a trailing slash on purpose: the client must not send "//tasks".
process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com/';
process.env.NEXT_PUBLIC_IDENTITY_URL = 'https://identity.example.com/';
process.env.NEXT_PUBLIC_COGNITO_ENDPOINT = 'http://cognito.example:9229';
process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID = 'client123';
