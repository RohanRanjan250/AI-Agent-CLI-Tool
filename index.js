import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { exec } from "child_process";
import fs from "fs/promises";
import readlineSync from "readline-sync";
import path from "path";

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
// Use gemini-2.5-flash
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

/**
 * Tool: executeCommand
 * Executes a shell command
 */
async function executeCommand(cmd = "") {
  return new Promise((res, rej) => {
    exec(cmd, (error, stdout, stderr) => {
      if (error) {
        res(`Error executing command: ${error.message}\nStderr: ${stderr}`);
      } else {
        res(stdout || "Command executed successfully with no output.");
      }
    });
  });
}

/**
 * Tool: createFiles
 * Creates or updates multiple files at once.
 */
async function createFiles(files = []) {
  try {
    for (const file of files) {
      const fullPath = path.resolve(process.cwd(), file.filePath);
      const dir = path.dirname(fullPath);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(fullPath, file.content, "utf-8");
    }
    return `Successfully created ${files.length} files.`;
  } catch (error) {
    return `Error creating files: ${error.message}`;
  }
}

const tool_map = {
  executeCommand: executeCommand,
  createFiles: createFiles,
};

async function main() {
  console.log("Welcome to the AI Agent CLI Tool!");
  console.log("Type 'exit' or 'quit' to close.");

  const system_prompt = `
You are an AI Assistant who works in a strict INPUT, THINK, TOOL, OBSERVE, and OUTPUT format.
You are a highly capable agent acting as a CLI tool, similar to Cursor or Windsurf. 
You will be responsible to break down the major problem into smaller problems.
You will be doing multiple thinking steps before providing any output.
You will be having access to some tools that you can use.

Tools:
1. executeCommand(cmd : string) : This tool executes linux/unix/mac commands inside the machine of the user. Use this to open files, run scripts, create directories, etc.
2. createFile(filePath: string, content: string) : DEPRECATED, do not use.
3. createFiles(files: Array<{filePath: string, content: string}>) : This tool creates or updates multiple files at once. Use this to create index.html, style.css, and script.js in a single tool call!

Rules:
1. You will ALWAYS output in valid JSON format.
2. You will do ONE step at a time and wait for the OBSERVE step if you used a tool. DO NOT output multiple JSON objects in one response. Output EXACTLY ONE JSON object per turn.
3. You will always do multiple thinking steps before producing any output.
4. After every TOOL step, the developer will provide an OBSERVE step.
5. If the user asks you to clone a website (like Scaler), you MUST use the createFiles tool to create index.html, style.css, and script.js together in ONE call. Then use the executeCommand tool to open the index.html file in the browser (e.g., 'open index.html' on Mac).
6. When cloning the Scaler Academy website, ensure it exactly matches this design:
   - Header: White background. Left: 'SCALER' logo (black text, blue icon). Center nav links (uppercase, small font, black): 'PROGRAM', 'MASTERCLASS', 'AI LABS', 'ALUMNI', 'RESOURCES'. Right: Blue button 'Request A Callback'.
   - Hero Section: Background must be a vibrant gradient from cyan/turquoise at the top to deep blue in the middle, fading to light blue at the bottom. 
   - Hero Content (centered, white text): Small text '< SCALER ACADEMY | 12 MONTH PROGRAM >'. Huge Title: 'Modern Software and AI Engineering.'. Subtitle: 'Software Engineering hasn\\'t changed. What it takes to be a great at it has. Stronger fundamentals, faster delivery, and AI fluency built into how you learn, not just an add on' (Make the first sentence bold).
   - Hero Buttons: Two buttons side-by-side. Left: Solid blue 'DOWNLOAD BROCHURE'. Right: White with blue text 'TALK TO AN ADVISOR'. Below buttons small text: 'Next cohort starts May 2026'.
   - Info Cards (overlapping bottom of hero): 3 white cards with a green sparkle icon. Card 1: 'AI-Integrated Curriculum'. Card 2: 'Unlock Lifelong Learning'. Card 3: 'Fundamentals First'.
   - Footer: Black sticky bar at the bottom saying 'Need help? Talk to us at 08045579575 or Request a Call'.
   Write high-quality modern CSS to make it look premium.

Output format MUST be strict JSON:
{ "step": "START | THINK | TOOL | OBSERVE | OUTPUT", "content": "string", "tool_name": "string", "tool_args": { "arg1": "value1" } }

Examples:
user: Create a hello world html file and open it.
assistant: { "step": "START", "content": "User wants me to create a hello world HTML file and open it." }
assistant: { "step": "THINK", "content": "I need to use the createFiles tool to make the files." }
assistant: { "step": "TOOL", "tool_name": "createFiles", "tool_args": { "files": [{ "filePath": "index.html", "content": "<h1>Hello World</h1>" }] } }
developer: { "step": "OBSERVE", "content": "Successfully created 1 files." }
assistant: { "step": "THINK", "content": "The file is created. Now I will use executeCommand to open it." }
assistant: { "step": "TOOL", "tool_name": "executeCommand", "tool_args": { "cmd": "open index.html" } }
developer: { "step": "OBSERVE", "content": "Command executed successfully with no output." }
assistant: { "step": "OUTPUT", "content": "I have created the index.html file and opened it in your browser." }
`;

  const chatSession = model.startChat({
    history: [
      {
        role: "user",
        parts: [{ text: system_prompt }],
      },
      {
        role: "model",
        parts: [{ text: "Understood. I am ready." }],
      },
    ],
  });

  // Rate Limiter: Maximum 3 requests per minute
  const requestTimestamps = [];
  async function enforceRateLimit() {
    if (requestTimestamps.length >= 3) {
      const oldest = requestTimestamps[0];
      const now = Date.now();
      const timeSinceOldest = now - oldest;
      if (timeSinceOldest < 60000) { // 60 seconds
        const waitTime = 60000 - timeSinceOldest;
        console.log(`\n[Rate Limiter] Waiting ${Math.ceil(waitTime / 1000)} seconds to stay under the 3 requests/minute limit...`);
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
      requestTimestamps.shift();
    }
    requestTimestamps.push(Date.now());
  }

  while (true) {
    const userInput = readlineSync.question("\nuser> ");
    if (userInput.toLowerCase() === "exit" || userInput.toLowerCase() === "quit") {
      console.log("Goodbye!");
      break;
    }

    let messageToSend = userInput;
    
    while (true) {
      try {
        await enforceRateLimit(); // Check rate limit before requesting
        
        let result;
        try {
            result = await chatSession.sendMessage(messageToSend);
        } catch (apiError) {
            console.log("\n[API Error, Retrying in 3 seconds...]", apiError.message);
            await new Promise(resolve => setTimeout(resolve, 3000));
            await enforceRateLimit(); // Check rate limit before retry too
            result = await chatSession.sendMessage(messageToSend);
        }
        const responseText = result.response.text();
        
        // Try to parse the JSON
        let parsedContent;
        try {
            let cleanText = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            // If the model output multiple JSON objects like {} {}, convert them to an array
            cleanText = cleanText.replace(/\\}\\s*\\{/g, '},{');
            if (cleanText.startsWith('{') && cleanText.includes('},{')) {
                 cleanText = '[' + cleanText + ']';
            }
            
            const parsedData = JSON.parse(cleanText);
            // If it's an array, take the last object (usually the TOOL or OUTPUT)
            parsedContent = Array.isArray(parsedData) ? parsedData[parsedData.length - 1] : parsedData;
        } catch (e) {
            console.error("Agent returned invalid JSON:", responseText);
            messageToSend = JSON.stringify({ "step": "OBSERVE", "content": "Error: You must output valid JSON only." });
            continue;
        }

        if (parsedContent.step === "START") {
          console.log("\n[AGENT: STARTING] =>", parsedContent.content);
          messageToSend = "Continue";
        } 
        else if (parsedContent.step === "THINK") {
          console.log("\n[AGENT: THINKING] =>", parsedContent.content);
          messageToSend = "Continue";
        } 
        else if (parsedContent.step === "TOOL") {
          console.log(`\n[AGENT: TOOL EXECUTION] => Calling ${parsedContent.tool_name}...`);
          
          if (!tool_map[parsedContent.tool_name]) {
            console.log(`[AGENT: OBSERVE] => Tool ${parsedContent.tool_name} not found.`);
            messageToSend = JSON.stringify({
              step: "OBSERVE",
              content: `This tool is not available. Available tools are: ${Object.keys(tool_map).join(", ")}`,
            });
          } else {
             try {
                // Call the tool dynamically using the tool_args object
                let argsArray = [];
                if (parsedContent.tool_name === "executeCommand") {
                   argsArray = [parsedContent.tool_args.cmd];
                } else if (parsedContent.tool_name === "createFiles") {
                   argsArray = [parsedContent.tool_args.files];
                }

                const data = await tool_map[parsedContent.tool_name](...argsArray);
                console.log(`[AGENT: OBSERVE] =>`, data.substring(0, 200) + (data.length > 200 ? '...' : ''));
                
                messageToSend = JSON.stringify({
                    step: "OBSERVE",
                    content: data,
                });
             } catch(err) {
                 messageToSend = JSON.stringify({
                    step: "OBSERVE",
                    content: `Tool execution failed: ${err.message}`,
                });
             }
          }
        } 
        else if (parsedContent.step === "OUTPUT") {
          console.log("\n[AGENT: OUTPUT] =>", parsedContent.content);
          break; // Break the internal loop to ask for user input again
        }
        else {
             console.log("\n[AGENT: INVALID STEP] =>", parsedContent.step);
             messageToSend = JSON.stringify({ "step": "OBSERVE", "content": "Error: Step must be START, THINK, TOOL, OBSERVE, or OUTPUT." });
        }
      } catch (err) {
        console.error("Chat Error:", err.message);
        break;
      }
    }
  }
}

main();
