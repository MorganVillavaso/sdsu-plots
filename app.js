'use strict';
// Empty starter: no test files, credentials, upload endpoints or backend yet.
const dialog = document.getElementById('test-dialog');
const openButtons = [document.getElementById('open-menu'), document.getElementById('open-center')];
let previousFocus = null;
function openTests() {
  previousFocus = document.activeElement;
  document.getElementById('test-search').value = '';
  dialog.showModal();
  document.getElementById('test-search').focus();
}
openButtons.forEach(button => button.addEventListener('click', openTests));
document.getElementById('close-menu').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => previousFocus?.focus());
dialog.addEventListener('click', event => {
  const bounds = dialog.getBoundingClientRect();
  if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
});
