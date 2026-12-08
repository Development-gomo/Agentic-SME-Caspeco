import { generateLlmsFullTxt } from '../../lib/agent/text/llms-full';
import { TEXT_PLAIN, staticResponse } from '../../lib/agent/text/shared';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  return staticResponse(await generateLlmsFullTxt(), TEXT_PLAIN);
}
