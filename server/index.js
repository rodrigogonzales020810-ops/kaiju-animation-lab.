import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app=express();app.use(cors());app.use(express.json({limit:'2mb'}));
const API_KEY=process.env.API_KEY;
if(!API_KEY)console.warn('WARNING: API_KEY is not set. Protected routes will reject requests.');
const reports=new Map();
function authorized(req){const h=req.headers.authorization||'';const token=h.startsWith('Bearer ')?h.slice(7):'';return !!API_KEY&&crypto.timingSafeEqual(Buffer.from(token.padEnd(API_KEY.length,'\0').slice(0,API_KEY.length)),Buffer.from(API_KEY));}
app.get('/health',(req,res)=>res.json({ok:true,service:'Kaiju Animation Lab MCP',mcp:'/mcp',reports:reports.size}));
app.post('/api/reports',(req,res)=>{if(!authorized(req))return res.status(401).json({error:'Unauthorized'});const r=req.body;if(!r||r.schema!=='kaiju-lab-report-v2'||typeof r.fileName!=='string'||!r.summary)return res.status(400).json({error:'Invalid report format'});const id=crypto.randomUUID();reports.set(id,{...r,id,receivedAt:new Date().toISOString()});while(reports.size>30)reports.delete(reports.keys().next().value);res.status(201).json({ok:true,id,fileName:r.fileName})});
function buildMcp(){const server=new McpServer({name:'kaiju-animation-lab',version:'2.0.0'});server.tool('list_kaiju_reports','List the GLB analysis reports uploaded from Kaiju Animation Lab.',{},async()=>({content:[{type:'text',text:JSON.stringify([...reports.values()].map(r=>({id:r.id,fileName:r.fileName,createdAt:r.createdAt,summary:r.summary})),null,2)}]}));server.tool('read_kaiju_report','Read a complete analysis report by its report ID.',{id:z.string().describe('Report ID returned by list_kaiju_reports')},async({id})=>{const r=reports.get(id);return r?{content:[{type:'text',text:JSON.stringify(r,null,2)}]}:{isError:true,content:[{type:'text',text:'Report not found. Upload the GLB report again from the web app.'}]}});server.tool('latest_kaiju_report','Read the most recently uploaded GLB analysis report.',{},async()=>{const r=[...reports.values()].at(-1);return r?{content:[{type:'text',text:JSON.stringify(r,null,2)}]}:{content:[{type:'text',text:'No reports uploaded yet.'}]}});server.tool('compare_kaiju_reports','Compare the structural summaries of two uploaded GLB reports.',{firstId:z.string(),secondId:z.string()},async({firstId,secondId})=>{const a=reports.get(firstId),b=reports.get(secondId);if(!a||!b)return{isError:true,content:[{type:'text',text:'One or both report IDs were not found.'}]};return{content:[{type:'text',text:JSON.stringify({first:{fileName:a.fileName,summary:a.summary,animations:a.animations.map(x=>x.name)},second:{fileName:b.fileName,summary:b.summary,animations:b.animations.map(x=>x.name)}},null,2)}]}});return server}
app.post('/mcp',async(req,res)=>{if(!authorized(req))return res.status(401).json({error:'Unauthorized'});try{const server=buildMcp();const transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined});res.on('close',()=>{transport.close();server.close()});await server.connect(transport);await transport.handleRequest(req,res,req.body)}catch(e){console.error('MCP error',e);if(!res.headersSent)res.status(500).json({error:'MCP request failed'})}});
app.get('/mcp',async(req,res)=>{if(!authorized(req))return res.status(401).end();res.status(405).json({error:'Use POST for stateless Streamable HTTP MCP'})});
const __dirname=path.dirname(fileURLToPath(import.meta.url));const dist=path.resolve(__dirname,'../dist');app.use(express.static(dist));app.get('*',(req,res)=>res.sendFile(path.join(dist,'index.html'),err=>{if(err)res.status(404).send('Kaiju Lab frontend not built. Run npm run build.')}));
const port=process.env.PORT||3000;app.listen(port,'0.0.0.0',()=>console.log(`Kaiju Animation Lab listening on ${port}`));
