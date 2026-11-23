// Offline capture: stores plain-text entries ("chai 40") in the same queue the app syncs from.
(function () {
  var KEY = "ledger:queue";
  var form = document.getElementById("form");
  var entry = document.getElementById("entry");
  var list = document.getElementById("queue");
  var status = document.getElementById("status");

  function read() {
    try {
      var items = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }

  function today() {
    var d = new Date();
    var pad = function (n) {
      return String(n).padStart(2, "0");
    };
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function render() {
    list.textContent = "";
    read().forEach(function (item) {
      var li = document.createElement("li");
      li.textContent =
        item.text || (item.form ? (item.form.payee || "Entry") + " " + item.form.amount : "Entry");
      list.appendChild(li);
    });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var text = entry.value.trim();
    if (!text) return;
    var id =
      self.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now() + "-" + Math.random().toString(36).slice(2, 12);
    var items = read();
    items.push({ id: id, at: Date.now(), text: text, date: today() });
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
      status.textContent = "Saved. It will sync when you're back online.";
      entry.value = "";
    } catch {
      status.textContent = "Couldn't save on this device.";
    }
    render();
  });

  document.getElementById("retry").addEventListener("click", function () {
    location.reload();
  });
  window.addEventListener("online", function () {
    location.reload();
  });
  render();
})();
