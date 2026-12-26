import {loadDeviceLibrary} from "../deviceLibraryApi";
import {emptyDeviceLibrary} from "../deviceLibraryData";
import {describe,it,expect,vi,beforeEach} from "vitest";
import {exportWorkspaceBackup} from "../workspaceBackup";
import {backupIndexPage,readSharedProject} from "../sharedProjects";
import {loadStockroom} from "../stockroomApi";
vi.mock("../sharedProjects",()=>({backupIndexPage:vi.fn(),readSharedProject:vi.fn()}));
vi.mock("../deviceLibraryApi",()=>({loadDeviceLibrary:vi.fn()}));
vi.mock("../stockroomApi",()=>({loadStockroom:vi.fn()}));
const stock={revision:1,updatedAt:"2026-12-25",document:{version:1 as const,items:[],cases:[]}};
const meta={id:"a",name:"Event",revision:4,updatedAt:"2026-12-25",kind:"project" as const};
const project={...meta,document:{version:44,name:"Event",nodes:[],edges:[]} as Awaited<ReturnType<typeof readSharedProject>>["document"]};
describe("workspace backup",()=>{
 beforeEach(()=>{vi.resetAllMocks();vi.mocked(loadDeviceLibrary).mockResolvedValue({revision:1,updatedAt:null,document:emptyDeviceLibrary()});vi.mocked(loadStockroom).mockResolvedValue(stock);vi.mocked(backupIndexPage).mockResolvedValue({projects:[meta],next:null});vi.mocked(readSharedProject).mockResolvedValue(project);});
 it("exports saved projects and stockroom, verifies unchanged revisions",async()=>{
  const result=await exportWorkspaceBackup(()=>{});expect(result).toMatchObject({format:"uplink-workspace",version:1,projects:[project],stockroom:stock});expect(backupIndexPage).toHaveBeenCalledTimes(2);
 });
 it("fails rather than exporting a mixed revision snapshot",async()=>{
  vi.mocked(readSharedProject).mockResolvedValue({...project,revision:5});await expect(exportWorkspaceBackup(()=>{})).rejects.toThrow(/changed during export/);
 });
 it("detects a stockroom change during export",async()=>{
  vi.mocked(loadStockroom).mockResolvedValueOnce(stock).mockResolvedValueOnce({...stock,revision:2});await expect(exportWorkspaceBackup(()=>{})).rejects.toThrow(/Workspace changed/);
 });
 it("includes and revision-checks the standalone user library",async()=>{
  const library={revision:2,updatedAt:null,document:{version:1 as const,templates:[],deleted:["custom-old"]}};vi.mocked(loadDeviceLibrary).mockResolvedValue(library);expect((await exportWorkspaceBackup(()=>{})).deviceLibrary).toEqual(library);
  vi.mocked(loadDeviceLibrary).mockResolvedValueOnce(library).mockResolvedValueOnce({...library,revision:3});await expect(exportWorkspaceBackup(()=>{})).rejects.toThrow(/Workspace changed/);
 });
 it("follows a paginated index and preserves template records",async()=>{
  const other={...meta,id:"b",kind:"template" as const};vi.mocked(backupIndexPage).mockImplementation(async after=>after==="a"?{projects:[other],next:null}:{projects:[meta],next:"a"});
  vi.mocked(readSharedProject).mockImplementation(async id=>id==="b"?{...project,...other}:project);
  expect((await exportWorkspaceBackup(()=>{})).projects.map(p=>p.kind)).toEqual(["project","template"]);
 });
});
