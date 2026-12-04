import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve('.');
const skill='C:/Users/Aditya/.codex/plugins/cache/openai-primary-runtime/presentations/26.1123.11515/skills/presentations';
const runtime='C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies';
process.env.RUNTIME_NODE_MODULES=runtime+'/node/node_modules';
const {finalizePresentation}=await import(pathToFileURL(skill+'/container_tools/artifact_tool_utils.mjs').href);
const result=await finalizePresentation({
 workspaceDir:root,
 candidatePath:path.join(root,'tmp/presentation-build/candidate.pptx'),
 finalPath:path.join(root,'output/presentation-mgmi/MGMI-Product-Engineer.pptx'),
 pythonExecutable:runtime+'/python/python.exe',
 integrityValidatorPath:skill+'/container_tools/inspect_presentation_package_integrity.py',
 layoutValidatorPath:skill+'/container_tools/inspect_presentation_layout_geometry.py',
 layoutArgs:['--expected-slide-size-emu','12192000,6858000','--validate-bullet-geometry','--validate-heading-fit',...([4,9,10,13,14].flatMap(n=>['--require-native-table-slide',String(n)]))],
 explicitTotalSlideCount:14,
 requiredNativeTableOwnerSlides:[4,9,10,13,14],
 fontPolicy:{basis:'design',families:['Arial','Consolas']},
 verifyArtifactToolImport:true,
 receiptPath:path.join(root,'tmp/presentation-build/validation.json')
});
console.log(JSON.stringify(result));
