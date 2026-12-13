/**
 * preview-picker.js - Client script injected into preview iframes for DOM picking.
 * Communicates with parent via postMessage.
 */
(() => {
	"use strict";

	// State
	let isActive = false;
	let highlightEl = null;
	let hoveredEl = null;
	const rootStyles = getComputedStyle(document.documentElement);
	const rootVars = {};
	for (let i = 0; i < rootStyles.length; i++) {
		const prop = rootStyles[i];
		if (prop.startsWith("--")) {
			rootVars[prop] = rootStyles.getPropertyValue(prop).trim();
		}
	}

	// Message types
	const MSG_TYPES = {
		ACTIVATE: "cvp:activate",
		DEACTIVATE: "cvp:deactivate",
		HOVER: "cvp:hover",
		PICK: "cvp:pick",
		ELEMENT_DATA: "cvp:element-data",
		ERROR: "cvp:error",
	};

	// Send message to parent
	function sendToParent(type, payload) {
		window.parent.postMessage({ type, payload, source: "cvp-picker" }, "*");
	}

	// Generate a readable CSS selector
	function getSelector(el) {
		if (!el || el === document.body) return "body";
		const parts = [];
		while (el && el !== document.body) {
			let part = el.tagName.toLowerCase();
			if (el.id) {
				part += `#${el.id}`;
				parts.unshift(part);
				break;
			}
			const classes = Array.from(el.classList)
				.filter((c) => !c.startsWith("cvp-"))
				.slice(0, 3)
				.join(".");
			if (classes) part += `.${classes}`;
			const parent = el.parentElement;
			if (parent) {
				const siblings = Array.from(parent.children).filter(
					(c) => c.tagName === el.tagName
				);
				if (siblings.length > 1) {
					const index = siblings.indexOf(el) + 1;
					part += `:nth-of-type(${index})`;
				}
			}
			parts.unshift(part);
			el = parent;
		}
		return parts.join(" > ");
	}

	// Get text snippet (max 80 chars)
	function getTextSnippet(el) {
		const text = (el.textContent || "").trim().replace(/\s+/g, " ");
		if (!text) return "";
		return text.length > 80 ? text.slice(0, 77) + "…" : text;
	}

	// Get computed styles of interest
	function getComputedStylesOfInterest(el) {
		const style = getComputedStyle(el);
		const props = [
			"fontSize",
			"lineHeight",
			"color",
			"backgroundColor",
			"marginTop",
			"marginBottom",
			"padding",
			"gap",
		];
		const result = {};
		for (const prop of props) {
			const value = style.getPropertyValue(prop);
			if (value && value !== "0px" && value !== "normal" && value !== "rgba(0, 0, 0, 0)") {
				result[prop] = value;
			}
		}
		return result;
	}

	// Match computed values to CSS custom properties from :root
	function matchTokens(styles) {
		const tokens = {};
		for (const [prop, value] of Object.entries(styles)) {
			for (const [varName, varValue] of Object.entries(rootVars)) {
				if (varValue === value || value.includes(varValue)) {
					tokens[prop] = varName;
					break;
				}
			}
		}
		return tokens;
	}

	// Create highlight overlay
	function createHighlight() {
		const el = document.createElement("div");
		el.id = "cvp-highlight";
		el.style.cssText = `
			position: fixed;
			pointer-events: none;
			border: 2px solid #22d3ee;
			background: rgba(34, 211, 238, 0.1);
			box-shadow: 0 0 0 1px #22d3ee, 0 0 8px rgba(34, 211, 238, 0.4);
			border-radius: 4px;
			z-index: 2147483646;
			display: none;
			transition: all 50ms ease-out;
		`;
		document.documentElement.appendChild(el);
		return el;
	}

	// Update highlight position
	function updateHighlight(el) {
		if (!highlightEl) highlightEl = createHighlight();
		const rect = el.getBoundingClientRect();
		highlightEl.style.left = `${rect.left + window.scrollX}px`;
		highlightEl.style.top = `${rect.top + window.scrollY}px`;
		highlightEl.style.width = `${rect.width}px`;
		highlightEl.style.height = `${rect.height}px`;
		highlightEl.style.display = "block";
	}

	// Hide highlight
	function hideHighlight() {
		if (highlightEl) highlightEl.style.display = "none";
	}

	// Handle mouse move
	function onMouseMove(e) {
		if (!isActive) return;
		const el = e.target;
		if (el === highlightEl || el.id === "cvp-highlight" || el.closest("#cvp-highlight")) return;
		if (el !== hoveredEl) {
			hoveredEl = el;
			updateHighlight(el);
			sendToParent(MSG_TYPES.HOVER, { selector: getSelector(el) });
		}
	}

	// Handle click (pick)
	function onClick(e) {
		if (!isActive) return;
		e.preventDefault();
		e.stopPropagation();
		const el = e.target;
		if (el === highlightEl || el.id === "cvp-highlight") return;

		const selector = getSelector(el);
		const textSnippet = getTextSnippet(el);
		const styles = getComputedStylesOfInterest(el);
		const tokens = matchTokens(styles);

		sendToParent(MSG_TYPES.PICK, {
			selector,
			textSnippet,
			styles,
			tokens,
			viewport: window.cvpViewportName || "unknown",
		});

		// Deactivate after pick
		deactivate();
	}

	// Activate picker
	function activate(viewportName) {
		if (isActive) return;
		isActive = true;
		window.cvpViewportName = viewportName;
		document.addEventListener("mousemove", onMouseMove, true);
		document.addEventListener("click", onClick, true);
		document.body.style.cursor = "crosshair";
		sendToParent(MSG_TYPES.ACTIVATE, { viewport: viewportName });
	}

	// Deactivate picker
	function deactivate() {
		if (!isActive) return;
		isActive = false;
		document.removeEventListener("mousemove", onMouseMove, true);
		document.removeEventListener("click", onClick, true);
		document.body.style.cursor = "";
		hideHighlight();
		sendToParent(MSG_TYPES.DEACTIVATE, {});
	}

	// Listen for messages from parent
	window.addEventListener("message", (event) => {
		if (event.data?.source !== "cvp-parent") return;
		const { type, payload } = event.data;
		switch (type) {
			case MSG_TYPES.ACTIVATE:
				activate(payload.viewportName);
				break;
			case MSG_TYPES.DEACTIVATE:
				deactivate();
				break;
		}
	});

	// Notify parent that picker is ready
	sendToParent("cvp:ready", {});
})();