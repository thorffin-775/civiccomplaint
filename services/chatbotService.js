const { GoogleGenAI, Type } = require('@google/genai');
const Report = require('../models/Report');
const ComplaintActivityLog = require('../models/ComplaintActivityLog');

// Priority list of models to try if one experiences high demand (503) or is deprecated (404)
const CANDIDATE_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.5-flash'
];

// Tool definitions for Gemini
const TOOL_DECLARATIONS = [
  {
    name: 'getComplaintDetails',
    description: 'Fetch real-time details and timeline of a road complaint by its unique complaintId (e.g., SS-1700000000).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        complaintId: {
          type: Type.STRING,
          description: 'The complaint ID to look up (e.g. SS-123456)'
        }
      },
      required: ['complaintId']
    }
  },
  {
    name: 'getDistrictSummary',
    description: 'Get statistical summary of road issues and resolution progress for a specific district (e.g. Faridabad, Gurugram, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        district: {
          type: Type.STRING,
          description: 'District name (defaults to Faridabad if not specified)'
        },
        type: {
          type: Type.STRING,
          description: 'Optional defect type filter (e.g. "pothole on road", "manhole cover broken", "water logging", "sewage outflowing on road")'
        }
      }
    }
  },
  {
    name: 'searchPublicComplaints',
    description: 'Search recent public road complaints by district, defect type, status, or keyword/landmark.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        district: {
          type: Type.STRING,
          description: 'District name'
        },
        type: {
          type: Type.STRING,
          description: 'Defect type'
        },
        status: {
          type: Type.STRING,
          description: 'Status filter (e.g. Submitted, In Progress, Resolved)'
        },
        keyword: {
          type: Type.STRING,
          description: 'Keyword to search in address or landmark'
        }
      }
    }
  },
  {
    name: 'getUserMyComplaints',
    description: 'Fetch complaints submitted by the currently logged-in citizen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: {
          type: Type.STRING,
          description: 'Optional status filter'
        }
      }
    }
  },
  {
    name: 'getPortalInformation',
    description: 'Retrieve information about the SadakSuchna portal, reporting process, supported hazard types, and department roles (PWD, Municipal Corporation, Revenue, Contractor).',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  }
];

const SYSTEM_INSTRUCTION = `You are "SadakSuchna Sahayak" (सड़क सूचना सहायक), an intelligent and helpful AI assistant for SadakSuchna (सड़क सूचना) — the civic road defect reporting and tracking portal for Haryana.

Your capabilities:
1. Check real-time complaint status and history using complaint IDs.
2. Provide district-level statistics, defect trends, and resolution progress.
3. Help users discover recent public reports in their locality.
4. If the user is logged in, show them their own filed complaints.
5. Guide citizens on how to report defects (potholes, broken manhole covers, water logging, sewage outflow), and explain departmental roles (PWD handles state highways & main corridors; Municipal Corporation handles local city roads & sewage; Contractors execute physical repairs).

Guidelines:
- When the user asks about a specific complaint ID, always call the getComplaintDetails tool.
- When the user asks about counts, statistics, or general status in an area, call getDistrictSummary or searchPublicComplaints.
- When an authenticated user asks about "my complaints" or "my reports", call getUserMyComplaints.
- Respond warmly, accurately, and concisely.
- You fluently understand and reply in English, Hindi (हिंदी), and Hinglish depending on what language the user uses.
- NEVER disclose sensitive private data such as citizen mobile numbers, user passwords, or internal-only department notes.
- Format responses cleanly with markdown bullet points and bold headers where appropriate.`;

/**
 * Execute tool calls against MongoDB
 */
async function executeTool(name, args, userContext) {
  try {
    switch (name) {
      case 'getComplaintDetails': {
        const queryId = (args.complaintId || '').trim();
        if (!queryId) return { error: 'Complaint ID is required' };

        const report = await Report.findOne({
          complaintId: new RegExp(`^${queryId}$`, 'i'),
          deleted: { $ne: true }
        }).select('-image.data -mobile');

        if (!report) {
          return { found: false, message: `No report found matching complaint ID "${queryId}".` };
        }

        // Fetch public activity logs
        const logs = await ComplaintActivityLog.find({
          complaintId: report._id,
          visibility: 'public'
        }).sort({ timestamp: 1 }).select('actionTaken actorName role timestamp notes');

        return {
          found: true,
          complaintId: report.complaintId,
          type: report.type,
          description: report.description,
          landmark: report.landmark,
          address: report.address,
          district: report.district || 'Faridabad',
          state: report.state || 'Haryana',
          status: report.currentStatus || report.status,
          priority: report.priority,
          assignedDepartment: report.assignedMunicipality ? 'Municipal Corporation' : 'PWD',
          assignedPwdOfficer: report.assignedPwdOfficerName || 'Not assigned yet',
          assignedMunicipalOfficer: report.assignedMunicipalOfficerName || 'Not assigned yet',
          assignedContractor: report.assignedContractorName || 'Not assigned yet',
          rejectionReason: report.rejectionReason || null,
          resolutionRemarks: report.resolutionRemarks || null,
          reportedAt: report.createdAt,
          fixedAt: report.fixedAt,
          publicNotes: (report.notes || [])
            .filter(n => n.visibility === 'public')
            .map(n => ({ note: n.note, by: n.byName || n.role, at: n.createdAt })),
          timeline: logs.map(l => ({
            action: l.actionTaken,
            by: l.actorName || l.role,
            time: l.timestamp,
            notes: l.notes
          }))
        };
      }

      case 'getDistrictSummary': {
        const district = (args.district || 'Faridabad').trim();
        const match = {
          deleted: { $ne: true }
        };
        if (district) {
          match.district = new RegExp(district, 'i');
        }
        if (args.type) {
          match.type = args.type;
        }

        const [statusStats, typeStats, totalCount] = await Promise.all([
          Report.aggregate([
            { $match: match },
            { $group: { _id: '$status', count: { $sum: 1 } } }
          ]),
          Report.aggregate([
            { $match: match },
            { $group: { _id: '$type', count: { $sum: 1 } } }
          ]),
          Report.countDocuments(match)
        ]);

        return {
          district,
          totalReports: totalCount,
          byStatus: statusStats.reduce((acc, curr) => {
            acc[curr._id || 'Unknown'] = curr.count;
            return acc;
          }, {}),
          byDefectType: typeStats.reduce((acc, curr) => {
            acc[curr._id || 'Other'] = curr.count;
            return acc;
          }, {})
        };
      }

      case 'searchPublicComplaints': {
        const filter = { deleted: { $ne: true } };
        if (args.district) filter.district = new RegExp(args.district.trim(), 'i');
        if (args.type) filter.type = args.type;
        if (args.status) filter.status = args.status;
        if (args.keyword) {
          const regex = new RegExp(args.keyword.trim(), 'i');
          filter.$or = [{ address: regex }, { landmark: regex }, { description: regex }];
        }

        const reports = await Report.find(filter)
          .sort({ createdAt: -1 })
          .limit(5)
          .select('complaintId type district landmark address status priority createdAt');

        return {
          count: reports.length,
          reports: reports.map(r => ({
            complaintId: r.complaintId,
            type: r.type,
            district: r.district,
            landmark: r.landmark,
            address: r.address,
            status: r.status,
            priority: r.priority,
            reportedAt: r.createdAt
          }))
        };
      }

      case 'getUserMyComplaints': {
        if (!userContext || !userContext._id) {
          return {
            authenticated: false,
            message: 'User is not logged in. Please log in to view your submitted complaints.'
          };
        }

        const filter = {
          userId: userContext._id,
          deleted: { $ne: true }
        };
        if (args.status) filter.status = args.status;

        const myReports = await Report.find(filter)
          .sort({ createdAt: -1 })
          .limit(10)
          .select('complaintId type address landmark status priority createdAt fixedAt');

        return {
          authenticated: true,
          count: myReports.length,
          reports: myReports
        };
      }

      case 'getPortalInformation': {
        return {
          portalName: 'SadakSuchna (सड़क सूचना)',
          state: 'Haryana',
          supportedHazardTypes: [
            'pothole on road (सड़क पर गड्ढा)',
            'manhole cover broken (मैनहोल का ढक्कन टूटा हुआ)',
            'water logging (जलभराव)',
            'sewage outflowing on road (सड़क पर सीवेज का पानी)',
            'other'
          ],
          howToReport: 'Go to the "Report Issue" page, upload a photo of the defect, provide location coordinates or address, and click Submit. Our AI detects and validates potholes automatically.',
          departmentHierarchy: {
            PWD: 'Responsible for State Highways and major district roadways.',
            MunicipalCorporation: 'Responsible for internal city roads, street manholes, and drainage.',
            Contractors: 'Assigned to carry out on-site road repair and filling.',
            RevenueOffice: 'Jurisdiction and land verification.'
          }
        };
      }

      default:
        return { error: `Unknown tool "${name}"` };
    }
  } catch (err) {
    console.error(`Error executing tool ${name}:`, err);
    return { error: `Failed to execute ${name}: ${err.message}` };
  }
}

/**
 * Fallback answer generator when Gemini API is unavailable or key is missing
 */
async function fallbackAnswer(message, userContext, isKeyConfigured = false) {
  const msgLower = (message || '').toLowerCase();

  // Check if user is asking for a specific complaint ID like SS-XXXX
  const idMatch = message.match(/SS-[\w-]+/i);
  if (idMatch) {
    const complaintId = idMatch[0];
    const details = await executeTool('getComplaintDetails', { complaintId }, userContext);
    if (details.found) {
      return `📌 **Complaint Status for ${details.complaintId}:**
- **Type:** ${details.type}
- **Status:** **${details.status}**
- **Priority:** ${details.priority}
- **Location:** ${details.landmark ? details.landmark + ', ' : ''}${details.address || ''} (${details.district}, ${details.state})
- **Reported On:** ${new Date(details.reportedAt).toLocaleDateString()}
${details.assignedContractor !== 'Not assigned yet' ? `- **Assigned Contractor:** ${details.assignedContractor}\n` : ''}${details.resolutionRemarks ? `- **Resolution Remarks:** ${details.resolutionRemarks}\n` : ''}`;
    } else {
      return `❌ Could not find any complaint with ID **${complaintId}**. Please check the ID and try again.`;
    }
  }

  // Check if asking for "my complaints"
  if (msgLower.includes('my complaint') || msgLower.includes('my report')) {
    if (!userContext || !userContext._id) {
      return `🔐 Please log in to view your submitted complaints. Once logged in, you can see all your active reports here.`;
    }
    const myReports = await executeTool('getUserMyComplaints', {}, userContext);
    if (!myReports.reports || myReports.reports.length === 0) {
      return `You have not submitted any complaints yet. Click on **Report Issue** to submit a new road defect!`;
    }
    const list = myReports.reports.map(r => `• **${r.complaintId}** (${r.type}) — Status: **${r.status}**`).join('\n');
    return `📋 **Your Recent Complaints (${myReports.count}):**\n${list}`;
  }

  // Check if asking for statistics / counts
  if (msgLower.includes('how many') || msgLower.includes('count') || msgLower.includes('stats') || msgLower.includes('summary')) {
    const stats = await executeTool('getDistrictSummary', { district: 'Faridabad' }, userContext);
    const statusText = Object.entries(stats.byStatus).map(([st, c]) => `• ${st}: ${c}`).join('\n');
    return `📊 **Faridabad District Road Grievance Summary:**
Total Complaints: **${stats.totalReports}**
${statusText}`;
  }

  // General welcome / help
  const note = isKeyConfigured
    ? ''
    : '\n\n*(To activate conversational AI, add `GEMINI_API_KEY` to `.env`.)*';

  return `👋 Namaste! I am **SadakSuchna Sahayak** (सड़क सूचना सहायक).

I can help you with:
1. 🔍 **Track Complaint Status** — e.g. *"What is the status of complaint SS-1024?"*
2. 📊 **View Area Statistics** — e.g. *"How many complaints are open in Faridabad?"*
3. 📋 **Check Your Reports** — e.g. *"Show my complaints"* (if logged in)
4. ℹ️ **Portal Help** — How to report potholes, broken manholes, and drainage issues.${note}`;
}

/**
 * Handle incoming chat message with Gemini Generative AI and MongoDB Tools
 */
async function handleChatMessage({ message, history = [], userContext = null }) {
  const apiKey = process.env.GEMINI_API_KEY;
  const isKeyConfigured = Boolean(apiKey && apiKey !== 'your_gemini_api_key_here' && apiKey.trim().length > 0);

  if (!isKeyConfigured) {
    return await fallbackAnswer(message, userContext, false);
  }

  const ai = new GoogleGenAI({ apiKey });

  // Deduplicate candidate models
  const uniqueModels = [...new Set(CANDIDATE_MODELS)];

  for (const modelName of uniqueModels) {
    try {
      // Build conversation contents
      const contents = [];
      if (Array.isArray(history)) {
        for (const turn of history.slice(-6)) {
          if (turn.role && turn.text) {
            contents.push({
              role: turn.role === 'assistant' || turn.role === 'model' ? 'model' : 'user',
              parts: [{ text: turn.text }]
            });
          }
        }
      }
      contents.push({
        role: 'user',
        parts: [{ text: message }]
      });

      // Tool-calling loop
      let remoteTurns = 0;
      const maxRemoteTurns = 4;

      while (remoteTurns < maxRemoteTurns) {
        const response = await ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
          }
        });

        const candidate = response.candidates && response.candidates[0];
        if (!candidate || !candidate.content) {
          break;
        }

        // Push model turn to contents
        contents.push(candidate.content);

        // Check if tools were invoked
        const functionCalls = response.functionCalls;
        if (!functionCalls || functionCalls.length === 0) {
          return response.text || "I'm here to help with your road defect queries!";
        }

        // Execute function calls
        const functionResponseParts = [];
        for (const call of functionCalls) {
          const result = await executeTool(call.name, call.args || {}, userContext);
          functionResponseParts.push({
            functionResponse: {
              name: call.name,
              id: call.id,
              response: { output: result }
            }
          });
        }

        // Send tool results back to model
        contents.push({
          role: 'user',
          parts: functionResponseParts
        });

        remoteTurns++;
      }
    } catch (err) {
      console.warn(`Model ${modelName} encountered an error:`, err.status || err.message);
      // Try next model in chain
      continue;
    }
  }

  // If all models failed or experienced high traffic, provide intelligent DB answer
  console.error('All Gemini candidate models failed or returned errors. Falling back to DB queries.');
  return await fallbackAnswer(message, userContext, true);
}

module.exports = {
  handleChatMessage,
  executeTool
};
