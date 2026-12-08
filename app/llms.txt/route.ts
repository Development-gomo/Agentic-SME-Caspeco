import { generateLlmsTxt } from '../../lib/agent/text/llms';
import { TEXT_PLAIN, staticResponse } from '../../lib/agent/text/shared';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  return staticResponse(await generateLlmsTxt(), TEXT_PLAIN);
}
