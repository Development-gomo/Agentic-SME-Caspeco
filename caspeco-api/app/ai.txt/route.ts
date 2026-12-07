import { generateAiTxt } from '../../lib/agent/text/ai-txt';
import { TEXT_PLAIN, staticResponse } from '../../lib/agent/text/shared';

export const dynamic = 'force-static';

export async function GET(): Promise<Response> {
  return staticResponse(await generateAiTxt(), TEXT_PLAIN);
}
