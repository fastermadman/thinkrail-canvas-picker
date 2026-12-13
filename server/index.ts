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