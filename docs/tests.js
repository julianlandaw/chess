(function () {
  'use strict';
  const frame = document.querySelector('iframe');
  frame.addEventListener('load', async () => {
    const summary = document.getElementById('summary');
    let results;
    try {
      // Finish the first database open before the browser runner navigates
      // away from this frame and starts the main Play session.
      const app = frame.contentWindow.QuietKnight;
      await app.ready;
      results = app.runSelfTests();
    } catch (error) {
      summary.className = 'fail';
      summary.textContent = 'App startup failed. ' + error.message;
      document.body.dataset.result = 'failed';
      return;
    }
    const failures = results.filter(result => !result.pass);
    summary.className = failures.length ? 'fail' : 'pass';
    summary.textContent = failures.length ? `${failures.length} of ${results.length} checks failed` : `All ${results.length} checks passed`;
    const list = document.getElementById('results');
    results.forEach(result => {
      const item = document.createElement('li');
      item.className = result.pass ? 'pass' : 'fail';
      item.textContent = `${result.pass ? 'PASS' : 'FAIL'} — ${result.name}${result.detail ? ` (${result.detail})` : ''}`;
      list.appendChild(item);
    });
    document.body.dataset.result = failures.length ? 'failed' : 'passed';
  });
}());
