"use strict";

const API = "https://sdsu-plots-api.g6nvnz24c5.workers.dev";

const dialog = document.getElementById("test-dialog");
const search = document.getElementById("test-search");
const count = dialog.querySelector(".test-count");
const results = dialog.querySelector(".no-tests");

let previousFocus = null;
let tests = [];

function showTests() {
  const query = search.value.trim().toLowerCase();
  results.replaceChildren();
  count.textContent = `${tests.length} tests`;

  if (tests.length === 0) {
    const heading = document.createElement("h3");
    heading.textContent = "No tests uploaded yet";

    const note = document.createElement("p");
    note.textContent = "Connected to your Cloudflare backend.";

    results.append(heading, note);
    return;
  }

  const matches = tests.filter(test =>
    test.name.toLowerCase().includes(query)
  );

  for (const test of matches) {
    const name = document.createElement("h3");
    name.textContent = test.name;

    const details = document.createElement("p");
    details.textContent = `${test.channels} channels`;

    results.append(name, details);
  }

  if (matches.length === 0) {
    results.textContent = "No matching tests.";
  }
}

async function openTests() {
  previousFocus = document.activeElement;
  search.value = "";
  dialog.showModal();
  search.focus();

  count.textContent = "Connecting…";
  results.textContent = "Loading test list…";

  try {
    const loaded = [];
    let cursor = null;

    do {
      const url = new URL(`${API}/tests`);
      if (cursor) url.searchParams.set("cursor", cursor);

      const response = await fetch(url, { cache: "no-store" });

      if (!response.ok) {
        throw new Error(`Backend returned ${response.status}`);
      }

      const page = await response.json();
      loaded.push(...page.tests);
      cursor = page.nextCursor;
    } while (cursor);

    tests = loaded;
    showTests();
  } catch (error) {
    count.textContent = "Connection failed";
    results.textContent = error.message;
  }
}

document.getElementById("open-menu").onclick = openTests;
document.getElementById("open-center").onclick = openTests;
document.getElementById("close-menu").onclick = () => dialog.close();

search.oninput = showTests;

dialog.addEventListener("close", () => previousFocus?.focus());

dialog.addEventListener("click", event => {
  const bounds = dialog.getBoundingClientRect();

  if (
    event.target === dialog &&
    (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    )
  ) {
    dialog.close();
  }
});
