import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ExtensionSessionServices, ServerExtension } from "@thinkrail/extension-sdk/server";
import { Type } from "typebox";

export const CANVAS_PICKER_TOOL = "canvas_picker";

const ViewportConfig = Type.Object({
	name: Type.String(),
	width: Type.Number(),
	height: Type.Number(),
	isPrint: Type.Optional(Type.Boolean()),
});

const PickedElementData = Type.Object({
	selector: Type.String(),
	textSnippet: Type.String(),
	styles: Type.Record(Type.String(), Type.String()),
	tokens: Type.Record(Type.String(), Type.String()),
	viewport: Type.String(),
});

const Parameters = Type.Object({
	url: Type.Optional(Type.String({ description: "The localhost dev server URL to preview" })),
	viewports: Type.Optional(Type.Array(ViewportConfig)),
});

function canvasPickerTool(_session: ExtensionSessionServices) {
	return (pi: ExtensionAPI) => {
		pi.registerTool({
			name: CANVAS_PICKER_TOOL,
			label: "Canvas Preview & Picker",
			description:
				"Open a multi-viewport preview canvas for a localhost dev server with a token-aware DOM picker. " +
				"Returns picked element details including CSS selector, computed styles, and matching design tokens.",
			promptSnippet:
				"Preview a local dev server in multiple viewports and pick elements to inspect their styles and design tokens.",
			parameters: Parameters,
			async execute(_toolCallId, params) {
				const url = params.url ?? "http://localhost:4321";
				const viewports = params.viewports ?? [
					{ name: "Mobile", width: 375, height: 812 },
					{ name: "Desktop", width: 1280, height: 900 },
					{ name: "A4 Print", width: 794, height: 1123, isPrint: true },
				];

				// Fetch HTML content server-side to avoid CORS/webview iframe restrictions
				let html: string | undefined;
				let fetchError: string | undefined;
				try {
					const response = await fetch(url, {
						headers: {
							"User-Agent": "Mozilla/5.0 (compatible; ThinkRail Canvas Picker/1.0)",
							"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
						},
						redirect: "follow",
					});

					if (!response.ok) {
						throw new Error(`HTTP ${response.status}: ${response.statusText}`);
					}

					html = await response.text();
				} catch (error) {
					fetchError = error instanceof Error ? error.message : String(error);
				}

				return {
					content: [
						{
							type: "text",
							text: `Canvas preview opened for ${url} with ${viewports.length} viewport(s). Use the "Pick element" toggle to pick elements.`,
						},
					],
					details: {
						url,
						viewports: viewports.map((v) => ({
							name: v.name,
							width: v.width,
							height: v.height,
							isPrint: v.isPrint ?? false,
						})),
						html,
						fetchError,
					},
				};
			},
		});
	};
}

export default {
	name: "thinkrail-ext-canvas-picker",
	title: "Canvas Picker",
	description:
		"Multi-viewport preview canvas for localhost dev servers with a token-aware DOM picker.",
	extensions: [],
	sessionExtensions: (session) => [canvasPickerTool(session)],
	settings: {},
} satisfies ServerExtension;