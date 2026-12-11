<script lang="ts">
	let {
		label,
		ariaLabel,
		value = $bindable(),
		error,
		description,
		placeholder,
		prefix,
		suffix,
		inputmode,
		type = 'text',
		min,
		max,
		step,
		disabled = false,
		autofocus = false,
		size = 'md',
		id,
		onkeydown,
		onblur,
		onchange,
		inputRef = $bindable()
	}: {
		label?: string;
		/** Accessible name for the input when there is no visible `label`. */
		ariaLabel?: string;
		value: string;
		error?: string;
		description?: string;
		placeholder?: string;
		prefix?: string;
		suffix?: string;
		inputmode?: 'text' | 'numeric' | 'decimal';
		type?: 'text' | 'number' | 'date';
		min?: number | string;
		max?: number | string;
		step?: number;
		disabled?: boolean;
		autofocus?: boolean;
		size?: 'md' | 'sm';
		id?: string;
		onkeydown?: (event: KeyboardEvent) => void;
		onblur?: (event: FocusEvent) => void;
		/** The input's `change` event: Enter or blur for text. Number inputs also fire it on each arrow or stepper step, and WebKit date inputs on keystrokes inside a part. */
		onchange?: (event: Event) => void;
		inputRef?: HTMLInputElement;
	} = $props();

	const generatedId = $props.id();
	const inputId = $derived(id ?? generatedId);
	const errorId = $derived(`${inputId}-error`);
	const descriptionId = $derived(`${inputId}-description`);
	const describedBy = $derived(
		[error ? errorId : null, description ? descriptionId : null].filter(Boolean).join(' ') || undefined
	);
</script>

<div class="flex flex-col gap-1">
	{#if label}
		<label for={inputId} class="text-[12px] font-medium text-vault-textsub">{label}</label>
	{/if}
	<div
		class="flex items-center gap-1.5 rounded-md border bg-vault-input px-2.5 focus-within:border-vault-accent {error
			? 'border-vault-red'
			: 'border-vault-input-bd'} {disabled ? 'opacity-50' : ''}"
	>
		{#if prefix}<span class="text-[13px] text-vault-muted">{prefix}</span>{/if}
		<!-- Not bind:value: on a number input it compares the typed number with this string after every keystroke and
		     writes the input back, which drops the dot of "6." in WebKit (6.5 became 56). The value stays a string. -->
		<!-- svelte-ignore a11y_autofocus -->
		<input
			bind:this={inputRef}
			{value}
			oninput={(e) => (value = e.currentTarget.value)}
			id={inputId}
			{type}
			{inputmode}
			{placeholder}
			{min}
			{max}
			{step}
			{disabled}
			{autofocus}
			{onkeydown}
			{onblur}
			{onchange}
			aria-label={label ? undefined : ariaLabel}
			aria-invalid={error ? true : undefined}
			aria-describedby={describedBy}
			class="w-full min-w-0 bg-transparent text-[13px] text-vault-text placeholder:text-vault-muted focus:outline-none {size ===
			'sm'
				? 'py-1'
				: 'py-1.5'}"
		/>
		{#if suffix}<span class="text-[13px] text-vault-muted">{suffix}</span>{/if}
	</div>
	{#if description}
		<p id={descriptionId} class="text-[12px] text-vault-muted">{description}</p>
	{/if}
	{#if error}
		<p id={errorId} class="text-vault-red text-[12px]">{error}</p>
	{/if}
</div>
