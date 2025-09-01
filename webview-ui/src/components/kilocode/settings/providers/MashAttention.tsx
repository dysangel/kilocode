import React, { useCallback } from "react"
import { VSCodeTextField, VSCodeCheckbox } from "@vscode/webview-ui-toolkit/react"
import { useAppTranslation } from "@src/i18n/TranslationContext"
import { StandardTooltip } from "@src/components/ui"
import { HelpCircle, Zap } from "lucide-react"
import { inputEventTransform } from "../../../settings/transforms"
import type { ProviderSettings } from "@roo-code/types"

interface MashAttentionProps {
	apiConfiguration: ProviderSettings
	setApiConfigurationField: (field: keyof ProviderSettings, value: ProviderSettings[keyof ProviderSettings]) => void
	errorMessage?: string
}

const MashAttention: React.FC<MashAttentionProps> = ({ apiConfiguration, setApiConfigurationField, errorMessage }) => {
	const { t: _t } = useAppTranslation()

	const handleInputChange = useCallback(
		<K extends keyof ProviderSettings, E>(
			field: K,
			transform: (event: E) => ProviderSettings[K] = inputEventTransform,
		) =>
			(event: E | Event) => {
				setApiConfigurationField(field, transform(event as E))
			},
		[setApiConfigurationField],
	)

	const handleCheckboxChange = useCallback(
		(field: keyof ProviderSettings) => (e: Event | any) => {
			const target = e?.target || e?.currentTarget
			const checked = target?.checked ?? false
			setApiConfigurationField(field, checked)
		},
		[setApiConfigurationField],
	)

	const mashAttentionEndpoint = apiConfiguration.mashAttentionEndpoint || "http://localhost:8888"
	const mashAttentionEnabled = apiConfiguration.mashAttentionEnabled ?? true
	const mashAttentionModelId = apiConfiguration.mashAttentionModelId || ""
	const mashAttentionApiKey = apiConfiguration.mashAttentionApiKey || ""
	const mashAttentionDebug = apiConfiguration.mashAttentionDebug ?? false
	const mashAttentionWindowSize = apiConfiguration.mashAttentionWindowSize
		? String(apiConfiguration.mashAttentionWindowSize)
		: ""
	const mashAttentionHistorySize = apiConfiguration.mashAttentionHistorySize
		? String(apiConfiguration.mashAttentionHistorySize)
		: ""

	return (
		<div className="space-y-4">
			{/* MashAttention Header */}
			<div className="flex items-center gap-2 mb-4">
				<Zap className="w-5 h-5 text-yellow-500" />
				<h3 className="text-lg font-semibold">MashAttention KV Cache Acceleration</h3>
				<StandardTooltip content="MashAttention provides instant context switching and KV cache acceleration for faster responses">
					<HelpCircle className="w-4 h-4 opacity-50" />
				</StandardTooltip>
			</div>

			{/* Enable/Disable Toggle */}
			<div className="flex items-center gap-3">
				<VSCodeCheckbox checked={mashAttentionEnabled} onChange={handleCheckboxChange("mashAttentionEnabled")}>
					Enable MashAttention acceleration
				</VSCodeCheckbox>
				<StandardTooltip content="When enabled, requests will be accelerated through the MashAttention server">
					<HelpCircle className="w-3 h-3 opacity-50" />
				</StandardTooltip>
			</div>

			{/* Server Endpoint */}
			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<span>MashAttention Server Endpoint</span>
					<StandardTooltip content="The URL of your MashAttention server (default: http://localhost:8888)">
						<HelpCircle className="w-3 h-3 opacity-50" />
					</StandardTooltip>
				</div>
				<VSCodeTextField
					value={mashAttentionEndpoint}
					onInput={handleInputChange("mashAttentionEndpoint")}
					placeholder="http://localhost:8888"
					disabled={!mashAttentionEnabled}
					className="w-full"
				/>
			</div>

			{/* Model Selection */}
			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<span>Model ID (Optional)</span>
					<StandardTooltip content="The model to use with MashAttention (e.g., qwen2.5-coder:7b)">
						<HelpCircle className="w-3 h-3 opacity-50" />
					</StandardTooltip>
				</div>
				<VSCodeTextField
					value={mashAttentionModelId}
					onInput={handleInputChange("mashAttentionModelId")}
					placeholder="e.g., qwen2.5-coder:7b"
					disabled={!mashAttentionEnabled}
					className="w-full"
				/>
			</div>

			{/* API Key (for underlying provider) */}
			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<span>API Key (Optional)</span>
					<StandardTooltip content="API key for the underlying LLM provider if required">
						<HelpCircle className="w-3 h-3 opacity-50" />
					</StandardTooltip>
				</div>
				<VSCodeTextField
					type="password"
					value={mashAttentionApiKey}
					onInput={handleInputChange("mashAttentionApiKey")}
					placeholder="Optional API key"
					disabled={!mashAttentionEnabled}
					className="w-full"
				/>
			</div>

			{/* Debug Mode Toggle */}
			<div className="flex items-center gap-3">
				<VSCodeCheckbox
					checked={mashAttentionDebug}
					onChange={handleCheckboxChange("mashAttentionDebug")}
					disabled={!mashAttentionEnabled}>
					Enable debug logging
				</VSCodeCheckbox>
				<StandardTooltip content="Show detailed request/response information in chat for debugging">
					<HelpCircle className="w-3 h-3 opacity-50" />
				</StandardTooltip>
			</div>

			{/* Window Size */}
			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<span>Sliding Window Size (Optional)</span>
					<StandardTooltip content="Size of the sliding window in tokens (e.g., 16384). Leave empty to use server default.">
						<HelpCircle className="w-3 h-3 opacity-50" />
					</StandardTooltip>
				</div>
				<VSCodeTextField
					value={mashAttentionWindowSize}
					onInput={(e: any) => {
						const value = e.target?.value || ""
						const numValue = value ? parseInt(value, 10) : undefined
						setApiConfigurationField("mashAttentionWindowSize", numValue)
					}}
					placeholder="e.g., 16384"
					disabled={!mashAttentionEnabled}
					className="w-full"
				/>
			</div>

			{/* History Size */}
			<div className="space-y-2">
				<div className="flex items-center gap-2">
					<span>Session History Size</span>
					<StandardTooltip content="Number of previous messages to inject when starting a new session (default: 5)">
						<HelpCircle className="w-3 h-3 opacity-50" />
					</StandardTooltip>
				</div>
				<VSCodeTextField
					value={mashAttentionHistorySize}
					onInput={(e: any) => {
						const value = e.target?.value || ""
						const numValue = value ? parseInt(value, 10) : undefined
						setApiConfigurationField("mashAttentionHistorySize", numValue)
					}}
					placeholder="5"
					disabled={!mashAttentionEnabled}
					className="w-full"
				/>
			</div>

			{/* Status Message */}
			{mashAttentionEnabled && (
				<div className="p-3 bg-yellow-500/10 border border-yellow-500/20 rounded-lg">
					<p className="text-sm">
						<strong>Status:</strong> MashAttention will accelerate your requests through the local server.
						Make sure the server is running at {mashAttentionEndpoint}.
					</p>
				</div>
			)}

			{/* Error Message */}
			{errorMessage && (
				<div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
					<p className="text-sm text-red-500">{errorMessage}</p>
				</div>
			)}

			{/* Info Box */}
			<div className="p-3 bg-vscode-editor-background border border-vscode-panel-border rounded-lg">
				<h4 className="font-semibold mb-2">How it works:</h4>
				<ul className="text-sm space-y-1 list-disc list-inside opacity-80">
					<li>MashAttention caches conversation context in modular KV shards</li>
					<li>Instant context switching without re-processing</li>
					<li>Automatic file and mode caching for faster responses</li>
					<li>Works with any OpenAI-compatible model</li>
				</ul>
			</div>
		</div>
	)
}

export default MashAttention
