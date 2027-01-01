/* Quote form, mobile menu, sticky CTA.
   LEAD ROUTING: set LEAD_WEBHOOK_URL to the endpoint that receives leads
   (for example a form backend, Zapier/Make webhook, or a Cloudflare Pages Function).
   While it is empty, the form validates but does NOT send or store anything,
   and tells the visitor this is a preview. It is now set to the live
   yakima-leads-intake Worker, which stores each lead and emails a notification. */
(function () {
  "use strict";

  var LEAD_WEBHOOK_URL = "https://yakima-leads-intake.darnfresh.workers.dev/lead"; // live lead capture (Cloudflare Worker)
  var SITE_ID = document.documentElement.getAttribute("data-site") || "leadgen-site";

  // Mobile menu
  var menuBtn = document.querySelector(".menu-btn");
  var menuPanel = document.getElementById("menu-panel");
  if (menuBtn && menuPanel) {
    menuBtn.addEventListener("click", function () {
      var open = menuPanel.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    menuPanel.addEventListener("click", function (e) {
      if (e.target.tagName === "A") {
        menuPanel.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Sticky mobile CTA: hide while the quote form is on screen
  var sticky = document.querySelector(".sticky-cta");
  var quote = document.getElementById("quote");
  if (sticky && quote && "IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      sticky.classList.toggle("hidden", entries[0].isIntersecting);
    }, { threshold: 0.15 }).observe(quote);
  }

  // Preselect service from links like ?service=Agricultural%20equipment#quote
  var params = new URLSearchParams(window.location.search);
  var preset = params.get("service");

  var forms = document.querySelectorAll("form.quote-form");
  Array.prototype.forEach.call(forms, function (form) {
    var status = form.querySelector(".form-status");
    var startedAt = Date.now();

    if (preset) {
      var sel = form.querySelector("select[name=service]");
      if (sel) {
        Array.prototype.forEach.call(sel.options, function (o) {
          if (o.value.toLowerCase() === preset.toLowerCase()) sel.value = o.value;
        });
      } else {
        Array.prototype.forEach.call(form.querySelectorAll('input[type=radio][name=service]'), function (o) {
          if (o.value.toLowerCase() === preset.toLowerCase()) o.checked = true;
        });
      }
    }

    function fieldOf(input) { return input.closest(".field") || input.closest(".check"); }

    function validateField(input) {
      var ok = true;
      var v = (input.value || "").trim();
      if (input.type === "radio") {
        ok = !input.required || !!form.querySelector('input[type=radio][name="' + input.name + '"]:checked');
      } else if (input.type === "checkbox") {
        ok = !input.required || input.checked;
      } else if (input.required && !v) {
        ok = false;
      } else if (input.type === "tel" && v) {
        var digits = v.replace(/\D/g, "");
        ok = digits.length >= 10 && digits.length <= 15;
      } else if (input.type === "email" && v) {
        ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
      } else if (input.name === "details" && v && v.length < 10) {
        ok = false;
      }
      var f = fieldOf(input);
      if (f) f.classList.toggle("invalid", !ok);
      input.setAttribute("aria-invalid", ok ? "false" : "true");
      return ok;
    }

    var inputs = form.querySelectorAll("input:not(.hp-input), select, textarea");
    Array.prototype.forEach.call(inputs, function (input) {
      input.addEventListener("blur", function () { if (input.dataset.touched) validateField(input); });
      input.addEventListener("input", function () { input.dataset.touched = "1"; if (fieldOf(input) && fieldOf(input).classList.contains("invalid")) validateField(input); });
      input.addEventListener("change", function () { input.dataset.touched = "1"; if (fieldOf(input) && fieldOf(input).classList.contains("invalid")) validateField(input); });
    });

    function show(kind, html) {
      status.className = "form-status show " + kind;
      status.innerHTML = html;
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var firstBad = null;
      Array.prototype.forEach.call(inputs, function (input) {
        input.dataset.touched = "1";
        if (!validateField(input) && !firstBad) firstBad = input;
      });
      if (firstBad) {
        show("fail", "Please fix the highlighted fields and try again.");
        firstBad.focus();
        return;
      }
      // Honeypot or instant submit = likely a bot. Pretend success, send nothing.
      var hp = form.querySelector(".hp-input");
      if ((hp && hp.value) || Date.now() - startedAt < 2500) {
        show("ok", "Thanks. Your request was received.");
        return;
      }

      var data = { site: SITE_ID, page: window.location.pathname, submitted_at: new Date().toISOString() };
      Array.prototype.forEach.call(inputs, function (input) {
        if (input.type === "radio") {
          if (input.checked) data[input.name] = input.value;
          else if (data[input.name] === undefined) data[input.name] = "";
        } else if (input.type === "checkbox" && input.name === "has_photos") {
          data.has_photos = input.checked ? "yes" : "no";
        } else {
          data[input.name] = input.type === "checkbox" ? input.checked : (input.value || "").trim();
        }
      });

      if (!LEAD_WEBHOOK_URL) {
        show("preview", "<strong>Preview mode:</strong> your details passed validation, but lead routing is not connected yet, so nothing was sent or saved.");
        return;
      }

      var btn = form.querySelector("button[type=submit]");
      if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = "Sending…"; }
      fetch(LEAD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(data)
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        form.reset();
        show("ok", "<strong>Thanks.</strong> Your request was received. An independent local provider may contact you using the details you gave.");
      }).catch(function () {
        show("fail", "Sorry, your request could not be sent. Please try again in a few minutes.");
      }).then(function () {
        if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label; }
      });
    });
  });
})();
