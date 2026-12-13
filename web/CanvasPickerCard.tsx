import { useEffect, useRef, useState, useCallback } from "react";
import { defineWebExtension, strArg, type ToolRenderProps } from "@thinkrail/extension-sdk/web";
import { Button } from "@thinkrail/extension-sdk/ui/button";
import { cn } from "@thinkrail/extension-sdk/ui/utils";
import { RefreshCw, MousePointer2, Copy, Check, X } from "lucide-react";
import type { ButtonIcon } from "@thinkrail/extension-sdk/ui/button";
import { IframeManager, type ViewportConfig, type PickedElementData } from "./iframe-loader";

const DEFAULT_VIEWPORTS: ViewportConfig[] = [
	{ name: "Mobile", width: 375, height: 812 },
	{ name: "Desktop", width: 1280, height: 900 },
	{ name: "A4 Print", width: 794, height: 1123, isPrint: true },
];

const DEFAULT_URL = "http://localhost:4321";

// Type guard for tool result details
interface CanvasPickerResult {
	details?: {
		url: string;
		viewports: ViewportConfig[];
	};
}

function getResultDetails(result: unknown): CanvasPickerResult["details"] {
	if (result && typeof result === "object" && "details" in result) {
		const details = (result as Record<string, unknown>).details;
		if (details && typeof details === "object") {
			return details as CanvasPickerResult["details"];
		}
	}
	return undefined;
}

function asButtonIcon(icon: React.ReactElement): ButtonIcon {
	return icon.type as ButtonIcon;
}

export function CanvasPickerCard({ args, result, status }: ToolRenderProps) {
	const [url, setUrl] = useState(strArg(args, "url") || DEFAULT_URL);
	const resultDetails = getResultDetails(result);
	const [viewports, setViewports] = useState<ViewportConfig[]>(
		resultDetails?.viewports?.length ? resultDetails.viewports : DEFAULT_VIEWPORTS
	);
	const [showA4, setShowA4] = useState(resultDetails?.viewports?.some((v: ViewportConfig) => v.isPrint) ?? true);
	const [pickedElement, setPickedElement] = useState<PickedElementData | null>(null);
	const [changeRequest, setChangeRequest] = useState("");
	const [isLoading, setIsLoading] = useState(false);
	const [copied, setCopied] = useState(false);

	// Per-instance IframeManager (not singleton)
	const iframeManagerRef = useRef<IframeManager | null>(null);
	const initializedRef = useRef(false);

	// Initialize iframe manager once
	useEffect(() => {
		iframeManagerRef.current = new IframeManager();
		iframeManagerRef.current.onPick((data) => {
			setPickedElement(data);
			setChangeRequest("");
		});
		iframeManagerRef.current.onError((error) => {
			console.error("Iframe error:", error);
		});

		return () => {
			iframeManagerRef.current?.destroy();
			iframeManagerRef.current = null;
		};
	}, []);

	// Sync config when URL or viewports change
	useEffect(() => {
		if (!initializedRef.current) return;
		iframeManagerRef.current?.setConfig(url, viewports);
	}, [url, viewports]);

	// Handle iframe refs from React rendering
	const setIframeRef = useCallback((viewportName: string) => (iframe: HTMLIFrameElement | null) => {
		if (iframe) {
			iframeManagerRef.current?.injectPickerScript(iframe, viewportName);
		}
	}, []);

	// Load iframes on mount and when viewports/config changes
	useEffect(() => {
		if (!initializedRef.current) {
			initializedRef.current = true;
			iframeManagerRef.current?.setConfig(url, viewports);
		}
		// IframeManager will inject scripts via setIframeRef as iframes mount
	}, [url, viewports, showA4]);

	const handleReload = async () => {
		setIsLoading(true);
		await iframeManagerRef.current?.reloadAll();
		setTimeout(() => setIsLoading(false), 500);
	};

	const handlePickerToggle = () => {
		const manager = iframeManagerRef.current;
		if (!manager) return;
		if (manager.getPickerActive()) {
			manager.deactivatePicker();
		} else {
			manager.activatePicker();
		}
	};

	const handleCopyToClipboard = async () => {
		if (!pickedElement) return;
		const instruction = formatAgentInstruction(pickedElement, changeRequest);
		try {
			await navigator.clipboard.writeText(instruction);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// Fallback: user can copy manually
		}
	};

	if (status === "error") {
		return (
			<div className="cvp:flex cvp:flex-col cvp:gap-4 cvp:p-4">
				<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:text-feedback-error">
					<X size={20} />
					<span className="tr-text-body">Failed to load canvas preview</span>
				</div>
				<pre className="cvp:p-3 cvp:bg-background-muted cvp:rounded cvp:overflow-auto tr-code-text-small">
					{strArg(result as Record<string, unknown>, "content[0].text") || "Unknown error"}
				</pre>
			</div>
		);
	}

	const visibleViewports = viewports.filter((vp) => !vp.isPrint || showA4);
	const manager = iframeManagerRef.current;
	const isPickerActive = manager?.getPickerActive() ?? false;

	return (
		<div className="cvp:flex cvp:flex-col cvp:gap-4 cvp:w-full" data-testid="canvas-picker-card">
			{/* Header with URL input and controls */}
			<div className="cvp:flex cvp:flex-wrap cvp:items-center cvp:gap-3 cvp:p-3 cvp:bg-background-subtle cvp:rounded-lg">
				<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:flex-1 cvp:min-w-0">
					<label htmlFor="cvp-url" className="tr-text-metadata cvp:text-text-muted cvp:whitespace-nowrap">
						Dev Server:
					</label>
					<input
						id="cvp-url"
						type="text"
						value={url}
						onChange={(e) => setUrl(e.target.value)}
						placeholder="http://localhost:4321"
						className={cn(
							"cvp:flex-1 cvp:min-w-0 cvp:px-3 cvp:py-2 cvp:bg-background cvp:border cvp:border-border cvp:rounded cvp:text-sm",
							"cvp:focus:outline-none cvp:focus:ring-2 cvp:focus:ring-primary cvp:focus:border-transparent"
						)}
						style={{ fontFamily: "var(--font-mono, ui-monospace, monospace)" }}
					/>
				</div>
				<div className="cvp:flex cvp:items-center cvp:gap-2">
					<Button
						variant="outline"
						size="s"
						iconLeft={isLoading ? asButtonIcon(<RefreshCw size={14} className="cvp:animate-spin" />) : asButtonIcon(<RefreshCw size={14} />)}
						onClick={handleReload}
						disabled={isLoading}
					>
						Genindlæs alle
					</Button>
					<Button
						variant={isPickerActive ? "primary" : "outline"}
						size="s"
						iconLeft={asButtonIcon(<MousePointer2 size={14} />)}
						onClick={handlePickerToggle}
					>
						{isPickerActive ? "Stop picking" : "Pick element"}
					</Button>
					<label className="cvp:flex cvp:items-center cvp:gap-1 cvp:cursor-pointer">
						<input
							type="checkbox"
							checked={showA4}
							onChange={(e) => setShowA4(e.target.checked)}
							className="cvp:w-4 cvp:h-4 cvp:accent-primary"
						/>
						<span className="tr-text-metadata cvp:text-text-muted">A4 Print</span>
					</label>
				</div>
			</div>

			{/* Viewport iframes — rendered by React, refs passed to IframeManager */}
			<div
				className="cvp:flex cvp:flex-wrap cvp:gap-4 cvp:justify-center cvp:min-h-[400px] cvp:items-start"
				style={{ overflow: "auto" }}
			>
				{visibleViewports.map((vp) => (
					<div key={vp.name} className="cvp:flex cvp:flex-col cvp:items-center cvp:gap-2">
						<span className="tr-text-metadata cvp:text-text-muted cvp:font-medium">
							{vp.name} ({vp.width}×{vp.height}{vp.isPrint ? "pt" : "px"})
						</span>
						<div className="cvp:relative">
							<iframe
								ref={setIframeRef(vp.name)}
								data-cvp-viewport={vp.name}
								src={url}
								width={vp.width}
								height={vp.height}
								style={{
									width: `${vp.width}px`,
									height: `${vp.height}px`,
									border: "1px solid var(--cvp-border, #e5e7eb)",
									borderRadius: "8px",
									background: "white",
									flexShrink: 0,
									boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
								}}
								sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
								title={`${vp.name} preview`}
							/>
						</div>
					</div>
				))}
			</div>

			{/* Picked element panel */}
			{pickedElement && (
				<div className="cvp:flex cvp:flex-col cvp:gap-3 cvp:p-4 cvp:bg-background-subtle cvp:rounded-lg cvp:border cvp:border-border">
					<div className="cvp:flex cvp:items-start cvp:justify-between cvp:gap-3">
						<div className="cvp:flex-1 cvp:min-w-0">
							<div className="cvp:flex cvp:items-center cvp:gap-2 cvp:flex-wrap">
								<span className="tr-code-text-small cvp:font-mono cvp:text-primary cvp:break-all">
									{pickedElement.selector}
								</span>
								<span className="tr-text-metadata cvp:text-text-muted cvp:whitespace-nowrap">
									{pickedElement.viewport}
								</span>
							</div>
							{pickedElement.textSnippet && (
								<p className="tr-text-body cvp:text-text-default cvp:mt-1 cvp:line-clamp-2">
									{pickedElement.textSnippet}
								</p>
							)}
						</div>
						<Button
							variant="outline"
							size="s"
							iconLeft={asButtonIcon(copied ? <Check size={14} /> : <Copy size={14} />)}
							onClick={handleCopyToClipboard}
						>
							{copied ? "Copied" : "Copy to clipboard"}
						</Button>
					</div>

					{/* Styles & Tokens */}
					<div className="cvp:grid cvp:grid-cols-2 cvp:gap-2 cvp:text-xs">
						<div>
							<span className="tr-text-metadata cvp:text-text-muted">Styles</span>
							<div className="cvp:mt-1 cvp:space-y-1">
								{Object.entries(pickedElement.styles).map(([prop, value]) => (
									<div key={prop} className="cvp:flex cvp:gap-2">
										<span className="cvp:font-mono cvp:text-text-muted cvp:min-w-[100px]">{prop}:</span>
										<span className="cvp:font-mono cvp:text-text-default cvp:break-all">{value}</span>
										{pickedElement.tokens[prop] && (
											<span className="cvp:px-1.5 cvp:py-0.5 cvp:bg-primary/10 cvp:text-primary cvp:rounded cvp:font-mono cvp:text-[10px]">
												token: {pickedElement.tokens[prop]}
											</span>
										)}
									</div>
								))}
								{Object.keys(pickedElement.styles).length === 0 && (
									<span className="tr-text-metadata cvp:text-text-muted">No relevant styles</span>
								)}
							</div>
						</div>
						<div>
							<span className="tr-text-metadata cvp:text-text-muted">Design Tokens</span>
							<div className="cvp:mt-1 cvp:space-y-1">
								{Object.entries(pickedElement.tokens).map(([prop, token]) => (
									<div key={prop} className="cvp:flex cvp:gap-2">
										<span className="cvp:font-mono cvp:text-text-muted cvp:min-w-[100px]">{prop}:</span>
										<span className="cvp:font-mono cvp:text-primary cvp:break-all">{token}</span>
									</div>
								))}
								{Object.keys(pickedElement.tokens).length === 0 && (
									<span className="tr-text-metadata cvp:text-text-muted">No matching tokens</span>
								)}
							</div>
						</div>
					</div>

					{/* Change request input */}
					<div className="cvp:flex cvp:flex-col cvp:gap-2 cvp:pt-2 cvp:border-t cvp:border-border">
						<label className="tr-text-metadata cvp:text-text-muted">Change request (English):</label>
						<textarea
							value={changeRequest}
							onChange={(e) => setChangeRequest(e.target.value)}
							placeholder="E.g. 'Make text larger and use --color-primary instead of blue'"
							rows={2}
							className={cn(
								"cvp:w-full cvp:px-3 cvp:py-2 cvp:bg-background cvp:border cvp:border-border cvp:rounded cvp:text-sm",
								"cvp:focus:outline-none cvp:focus:ring-2 cvp:focus:ring-primary cvp:focus:border-transparent",
								"cvp:resize-y cvp:min-h-[60px]"
							)}
						/>
						<Button
							variant="primary"
							size="s"
							iconLeft={asButtonIcon(<Copy size={14} />)}
							onClick={handleCopyToClipboard}
							disabled={!changeRequest.trim()}
						>
							Copy instruction to clipboard
						</Button>
					</div>
				</div>
			)}

			{!pickedElement && status === "done" && (
				<div className="cvp:flex cvp:flex-col cvp:items-center cvp:justify-center cvp:p-8 cvp:text-center cvp:text-text-muted">
					<MousePointer2 size={32} className="cvp:mb-2 cvp:opacity-50" />
					<p className="tr-text-body">Click "Pick element" and hover/click in a viewport to inspect an element.</p>
				</div>
			)}
		</div>
	);
}

function formatAgentInstruction(element: PickedElementData, changeRequest: string): string {
	const lines = [
		"## Selected element for change",
		"",
		`**Selector:** \`${element.selector}\``,
		`**Viewport:** ${element.viewport}`,
		element.textSnippet ? `**Text:** "${element.textSnippet}"` : "",
		"",
		"### Current computed styles",
		...Object.entries(element.styles).map(([prop, value]) => `- ${prop}: ${value}`),
		"",
		"### Matching design tokens (from :root)",
		...Object.entries(element.tokens).map(([prop, token]) => `- ${prop} → ${token}`),
		"",
		"---",
		"",
		"## Change request",
		changeRequest || "(none specified)",
		"",
		"---",
		"",
		"> **Rule:** Use **only existing design tokens** from the list above. If a required token is missing, **ask** before inventing new values.",
	];

	return lines.filter(Boolean).join("\n");
}

// Web extension descriptor
export default defineWebExtension({
	name: "thinkrail-ext-canvas-picker",
	toolRenderers: {
		canvas_picker: {
			renderer: CanvasPickerCard,
			options: {
				prominence: "primary",
				defaultExpanded: true,
				width: "content",
				summary: ({ args, result }) => {
					const url = strArg(args, "url") || "localhost";
					const resultDetails = getResultDetails(result);
					const count = resultDetails?.viewports?.length ?? 3;
					return `Canvas preview: ${url} (${count} viewports)`;
				},
			},
		},
	},
});