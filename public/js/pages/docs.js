const status = document.querySelector('#docs-status');
const documentView = document.querySelector('#api-document');

try {
  const response = await fetch('/openapi.json');
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const apiDocument = await response.json();
  documentView.textContent = JSON.stringify(apiDocument, null, 2);
  status.textContent = 'API reference loaded.';
} catch (error) {
  status.textContent = `Unable to load the API reference: ${error.message}`;
}
