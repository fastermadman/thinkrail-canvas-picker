/**
 * iframe-loader.ts - Handles iframe creation, picker script injection, and postMessage communication.
 * Framework-agnostic: works with React, Preact, Svelte, Vue, vanilla JS, etc.
 */

const DEBUG_IFRAME = true;

function log(...args: unknown[]) {
  if (DEBUG_IFRAME) console.log(`[cvp:iframe]`, new Date().toISOString(), ...args);
}

function logError(...args: unknown[]) {
  if (DEBUG_IFRAME) console.error(`[cvp:iframe:error]`, new Date().toISOString(), ...args);
}

export interface ViewportConfig {
	name: string;
	width: number;
	height: number;
	isPrint?: boolean;
}

export interface PickedElementData {
	selector: string;
	textSnippet: string;
	styles: Record<string, string>;
	tokens: Record<string, string>;
	viewport: string;
}

export type IframeMessageHandler = (data: PickedElementData) => void;
export type IframeReadyHandler = (viewportName: string) => void;
export type IframeErrorHandler = (viewportName: string, error: string) => void;

/**
 * Picker script injected into preview iframes.
 * - Reads :root custom properties fresh on each pick (no stale snapshot)
 * - Uses kebab-case for getPropertyValue (required by CSSStyleDeclaration)
 * - Stores results with camelCase keys for consistency with TypeScript types
 * - Avoids global window pollution
 */
// Using a regular string with escaped newlines to avoid nested template literal issues in TypeScript
const PICKER_SCRIPT = `
(() => {
	"use strict";

	let isActive = false;
	let highlightEl = null;
	let hoveredEl = null;

	const MSG_TYPES = {
		ACTIVATE: "cvp:activate",
		DEACTIVATE: "cvp:deactivate",
		HOVER: "cvp:hover",
		PICK: "cvp:pick",
		ELEMENT_DATA: "cvp:element-data",
		ERROR: "cvp:error",
		READY: "cvp:ready",
	};

	function sendToParent(type, payload) {
		window.parent.postMessage({ type, payload, source: "cvp-picker" }, "*");
	}

	function getSelector(el) {
		if (!el || el === document.body) return "body";
		const parts = [];
		while (el && el !== document.body) {
			let part = el.tagName.toLowerCase();
			if (el.id) {
				part += "#" + el.id;
				parts.unshift(part);
				break;
			}
			const classes = Array.from(el.classList)
				.filter((c) => !c.startsWith("cvp-"))
				.slice(0, 3)
				.join(".");
			if (classes) part += "." + classes;
			const parent = el.parentElement;
			if (parent) {
				const siblings = Array.from(parent.children).filter(
					(c) => c.tagName === el.tagName
				);
				if (siblings.length > 1) {
					const index = siblings.indexOf(el) + 1;
					part += ":nth-of-type(" + index + ")";
				}
			}
			parts.unshift(part);
			el = parent;
		}
		return parts.join(" > ");
	}

	function getTextSnippet(el) {
		const text = (el.textContent || "").trim().replace(/\\s+/g, " ");
		if (!text) return "";
		return text.length > 80 ? text.slice(0, 77) + "…" : text;
	}

	function getRootVars() {
		const rootStyles = getComputedStyle(document.documentElement);
		const vars = {};
		for (let i = 0; i < rootStyles.length; i++) {
			const prop = rootStyles[i];
			if (prop.startsWith("--")) {
				vars[prop] = rootStyles.getPropertyValue(prop).trim();
			}
		}
		return vars;
	}

	function getComputedStylesOfInterest(el) {
		const style = getComputedStyle(el);
		// Use kebab-case for getPropertyValue (required by CSSStyleDeclaration)
		const props = [
			"font-size",
			"line-height",
			"color",
			"background-color",
			"margin-top",
			"margin-bottom",
			"padding",
			"gap",
		];
		const result = {};
		for (const prop of props) {
			const value = style.getPropertyValue(prop);
			if (value && value !== "0px" && value !== "normal" && value !== "rgba(0, 0, 0, 0)") {
				// Store with camelCase key for consistency with TypeScript types
				const camelKey = prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
				result[camelKey] = value;
			}
		}
		return result;
	}

	function matchTokens(styles) {
		const tokens = {};
		const rootVars = getRootVars(); // Fresh read each time
		for (const [prop, value] of Object.entries(styles)) {
			for (const [varName, varValue] of Object.entries(rootVars)) {
				// Exact match only to avoid false positives on generic values (0px, 16px, inherit, etc.)
				if (varValue === value) {
					tokens[prop] = varName;
					break;
				}
			}
		}
		return tokens;
	}

	function createHighlight() {
		const el = document.createElement("div");
		el.id = "cvp-highlight";
		el.style.cssText = \`
			position: fixed;
			pointer-events: none;
			border: 2px solid #22d3ee;
			background: rgba(34, 211, 238, 0.1);
			box-shadow: 0 0 0 1px #22d3ee, 0 0 8px rgba(34, 211, 238, 0.4);
			border-radius: 4px;
			z-index: 2147483646;
			display: none;
			transition: all 50ms ease-out;
		\`;
		document.documentElement.appendChild(el);
		return el;
	}

	function updateHighlight(el) {
		if (!highlightEl) highlightEl = createHighlight();
		const rect = el.getBoundingClientRect();
		// position: fixed is viewport-relative; getBoundingClientRect() is also viewport-relative.
		// Do NOT add scrollX/scrollY — that would cause drift when page scrolls.
		highlightEl.style.left = rect.left + "px";
		highlightEl.style.top = rect.top + "px";
		highlightEl.style.width = rect.width + "px";
		highlightEl.style.height = rect.height + "px";
		highlightEl.style.display = "block";
	}

	function hideHighlight() {
		if (highlightEl) highlightEl.style.display = "none";
	}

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

		// Pass viewportName via payload instead of global window.cvpViewportName
		sendToParent(MSG_TYPES.PICK, {
			selector,
			textSnippet,
			styles,
			tokens,
			viewport: viewportName,
		});

		deactivate();
	}

	// viewportName captured from activate() call
	let viewportName = "unknown";

	function activate(name) {
		if (isActive) return;
		isActive = true;
		viewportName = name;
		document.addEventListener("mousemove", onMouseMove, true);
		document.addEventListener("click", onClick, true);
		document.body.style.cursor = "crosshair";
		sendToParent(MSG_TYPES.ACTIVATE, { viewport: viewportName });
	}

	function deactivate() {
		if (!isActive) return;
		isActive = false;
		document.removeEventListener("mousemove", onMouseMove, true);
		document.removeEventListener("click", onClick, true);
		document.body.style.cursor = "";
		hideHighlight();
		sendToParent(MSG_TYPES.DEACTIVATE, {});
	}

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

	sendToParent(MSG_TYPES.READY, {});
})();
`;

export class IframeManager {
	private iframes: Map<string, HTMLIFrameElement> = new Map();
	private handlers: Map<string, IframeMessageHandler> = new Map();
	private readyHandlers: Map<string, IframeReadyHandler> = new Map();
	private errorHandlers: Map<string, IframeErrorHandler> = new Map();
	private globalMessageHandler: ((event: MessageEvent) => void) | null = null;
	private url: string = "";
	private viewports: ViewportConfig[] = [];
	private container: HTMLElement | null = null;
	private isPickerActive = false;
	private expectedOrigin: string = "";
	private parentOrigin: string = "";
	private useSrcdoc = true; // Track if we're using srcdoc (same-origin) or src (cross-origin)

	constructor() {
		this.setupGlobalMessageListener();
		// Capture parent origin for srcdoc iframes
		this.parentOrigin = window.location.origin;
	}

	private setupGlobalMessageListener() {
		this.globalMessageHandler = (event: MessageEvent) => {
			// Verify message comes from one of our iframes
			const iframe = Array.from(this.iframes.values()).find(
				(iframe) => iframe.contentWindow === event.source
			);
			if (!iframe) return;

			// For srcdoc iframes (same-origin), accept messages from parent origin
			// For src iframes (cross-origin), verify against expectedOrigin
			const allowedOrigins = this.useSrcdoc 
				? [this.parentOrigin, this.expectedOrigin] 
				: [this.expectedOrigin];
			
			if (this.expectedOrigin && !allowedOrigins.includes(event.origin)) {
				console.warn(`[cvp] Ignoring message from unexpected origin: ${event.origin} (allowed: ${allowedOrigins.join(", ")})`);
				return;
			}

			if (!event.data || event.data.source !== "cvp-picker") return;
			const { type, payload } = event.data;

			const viewportName = iframe.dataset.cvpViewport ?? "unknown";

			switch (type) {
				case "cvp:ready":
					this.readyHandlers.get(viewportName)?.(viewportName);
					break;
				case "cvp:pick":
					this.handlers.get(viewportName)?.({ ...payload, viewport: viewportName });
					break;
				case "cvp:hover":
					// Could be used for live preview
					break;
				case "cvp:activate":
					break;
				case "cvp:deactivate":
					break;
				case "cvp:error":
					this.errorHandlers.get(viewportName)?.(viewportName, payload.message);
					break;
			}
		};
		window.addEventListener("message", this.globalMessageHandler);
	}

	setContainer(container: HTMLElement) {
		this.container = container;
	}

	setConfig(url: string, viewports: ViewportConfig[]) {
		this.url = url;
		this.viewports = viewports;
		// Extract origin for postMessage verification
		try {
			this.expectedOrigin = new URL(url).origin;
		} catch {
			this.expectedOrigin = "";
		}
		// We use srcdoc for same-origin rendering
		this.useSrcdoc = true;
		this.parentOrigin = window.location.origin;
	}

	onPick(handler: IframeMessageHandler) {
		this.viewports.forEach((vp) => this.handlers.set(vp.name, handler));
	}

	onReady(handler: IframeReadyHandler) {
		this.viewports.forEach((vp) => this.readyHandlers.set(vp.name, handler));
	}

	onError(handler: IframeErrorHandler) {
		this.viewports.forEach((vp) => this.errorHandlers.set(vp.name, handler));
	}

	async loadIframes() {
		if (!this.container) throw new Error("Container not set");
		this.clearIframes();

		for (const vp of this.viewports) {
			await this.createIframe(vp);
		}
	}

	private async createIframe(vp: ViewportConfig): Promise<HTMLIFrameElement> {
		return new Promise((resolve, reject) => {
			const iframe = document.createElement("iframe");
			iframe.dataset.cvpViewport = vp.name;
			iframe.style.width = `${vp.width}px`;
			iframe.style.height = `${vp.height}px`;
			iframe.style.border = "1px solid var(--cvp-border, #e5e7eb)";
			iframe.style.borderRadius = "8px";
			iframe.style.background = "white";
			iframe.style.flexShrink = "0";
			iframe.style.boxShadow = "0 4px 6px -1px rgb(0 0 0 / 0.1)";
			// Use srcdoc for same-origin rendering (will be set by parent component)
			iframe.srcdoc = "";
			iframe.sandbox = "allow-scripts allow-same-origin allow-forms allow-popups";

			log(`Creating iframe for ${vp.name}`, { viewport: vp.name, width: vp.width, height: vp.height, useSrcdoc: this.useSrcdoc });

			const timeout = setTimeout(() => {
				const errorMsg = `Iframe ${vp.name} load timeout after 30s`;
				logError(errorMsg);
				this.errorHandlers.get(vp.name)?.(vp.name, errorMsg);
				reject(new Error(errorMsg));
			}, 30000);

			iframe.onload = () => {
				clearTimeout(timeout);
				log(`Iframe ${vp.name} onload fired`, { readyState: iframe.contentDocument?.readyState });
				this.injectPickerScript(iframe, vp.name);
				this.iframes.set(vp.name, iframe);
				if (this.container) this.container.appendChild(iframe);
				resolve(iframe);
			};

			iframe.onerror = (event) => {
				clearTimeout(timeout);
				const errorMsg = `Iframe ${vp.name} failed to load`;
				logError(`Iframe ${vp.name} onerror fired`, { event });
				this.errorHandlers.get(vp.name)?.(vp.name, errorMsg);
				reject(new Error(errorMsg));
			};
		});
	}

	public injectPickerScript(iframe: HTMLIFrameElement, viewportName: string) {
		try {
			const doc = iframe.contentDocument || iframe.contentWindow?.document;
			if (!doc) {
				logError(`Cannot inject picker script into ${viewportName}: no document`);
				return;
			}

			// Wait for document to be ready
			const inject = () => {
				if (doc.readyState === "complete" || doc.readyState === "interactive") {
					const script = doc.createElement("script");
					script.textContent = PICKER_SCRIPT;
					(doc.head || doc.documentElement).appendChild(script);
					log(`Picker script injected into ${viewportName}`);
				} else {
					doc.addEventListener("DOMContentLoaded", inject, { once: true });
				}
			};
			inject();
		} catch (e) {
			logError(`Failed to inject picker script into ${viewportName}:`, e);
		}
	}

	activatePicker(viewportName?: string) {
		this.isPickerActive = true;
		const targets = viewportName
			? [this.iframes.get(viewportName)].filter(Boolean) as HTMLIFrameElement[]
			: Array.from(this.iframes.values());

		for (const iframe of targets) {
			const vpName = iframe.dataset.cvpViewport ?? "unknown";
			iframe.contentWindow?.postMessage(
				{ type: "cvp:activate", payload: { viewportName: vpName }, source: "cvp-parent" },
				this.useSrcdoc ? this.parentOrigin : (this.expectedOrigin || "*")
			);
		}
	}

	deactivatePicker() {
		this.isPickerActive = false;
		for (const iframe of this.iframes.values()) {
			iframe.contentWindow?.postMessage(
				{ type: "cvp:deactivate", payload: {}, source: "cvp-parent" },
				this.useSrcdoc ? this.parentOrigin : (this.expectedOrigin || "*")
			);
		}
	}

	async reloadAll() {
		for (const [vpName, iframe] of this.iframes.entries()) {
			await new Promise<void>((resolve) => {
				iframe.onload = () => {
					this.injectPickerScript(iframe, vpName);
					resolve();
				};
				// For srcdoc iframes, we need to re-trigger load by setting srcdoc again
				// The parent component manages srcdoc content, so we just re-inject script
				this.injectPickerScript(iframe, vpName);
				resolve();
			});
		}
	}

	getPickerActive(): boolean {
		return this.isPickerActive;
	}

	clearIframes() {
		for (const iframe of this.iframes.values()) {
			iframe.remove();
		}
		this.iframes.clear();
	}

	destroy() {
		this.deactivatePicker(); // Ensure picker is deactivated before cleanup
		this.clearIframes();
		if (this.globalMessageHandler) {
			window.removeEventListener("message", this.globalMessageHandler);
			this.globalMessageHandler = null;
		}
		this.handlers.clear();
		this.readyHandlers.clear();
		this.errorHandlers.clear();
	}
}

// No singleton export — instantiate per component in CanvasPickerCard