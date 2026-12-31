/** Prompt Motion content is shown only where this is set (preview and local), not in production. */
export const promptMotionEnabled = () => process.env.PROMPT_MOTION_ENABLED?.trim().toLowerCase() === 'true';
