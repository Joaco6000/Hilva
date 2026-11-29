using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[ComVisible(true), ClassInterface(ClassInterfaceType.AutoDual)]
public class SessionVault {
 readonly string path;
 public SessionVault(string directory) {Directory.CreateDirectory(directory);path=Path.Combine(directory,"session.bin");}
 public string read() {try{return File.Exists(path)?Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser)):"";}catch{clear();return "";}}
 public bool save(string value) {try{if(value==null||value.Length>32768)return false;byte[] encrypted=ProtectedData.Protect(Encoding.UTF8.GetBytes(value),null,DataProtectionScope.CurrentUser);string temp=path+".tmp";File.WriteAllBytes(temp,encrypted);if(File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);return true;}catch{return false;}}
 public bool clear() {try{if(File.Exists(path))File.Delete(path);if(File.Exists(path+".tmp"))File.Delete(path+".tmp");return true;}catch{return false;}}
}
public class HilvaWindow:Form {
 readonly WebView2 web=new WebView2();
 const string StartUrl="https://appassets.androidplatform.net/assets/index.html";
 readonly string dataDirectory;
 readonly bool smoke;
  string backendHost="";
 public HilvaWindow(string data,bool test=false){dataDirectory=data;smoke=test;Text="Hilva";Width=1100;Height=800;MinimumSize=new System.Drawing.Size(420,560);StartPosition=FormStartPosition.CenterScreen;web.Dock=DockStyle.Fill;Controls.Add(web);Shown+=Start;}
 async void Start(object sender,EventArgs args){try{
  string content=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"appcontent");
  string originFile=Path.Combine(content,"backend-origin.txt");
  Uri backend;
  if(File.Exists(originFile)){string origin=File.ReadAllText(originFile).Trim();if(origin.Length>0){if(!Uri.TryCreate(origin,UriKind.Absolute,out backend)||backend.Scheme!="https"||!System.Text.RegularExpressions.Regex.IsMatch(backend.Host,@"^[a-z0-9]+\.supabase\.co$")||!backend.IsDefaultPort||backend.AbsolutePath!="/"||backend.UserInfo!=""||backend.Query!=""||backend.Fragment!="")throw new Exception("Configuración del servidor inválida");backendHost=backend.Host;}}
  string assets=Path.Combine(content,"assets");if(!File.Exists(Path.Combine(assets,"index.html")))throw new Exception("Falta la carpeta assets. Extraé el ZIP completo antes de abrir Hilva.");
  var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(dataDirectory,"WebView2"));
  await web.EnsureCoreWebView2Async(environment);
  web.CoreWebView2.Settings.AreDevToolsEnabled=false;web.CoreWebView2.Settings.AreDefaultContextMenusEnabled=false;
  web.CoreWebView2.Settings.IsStatusBarEnabled=false;web.CoreWebView2.Settings.IsPasswordAutosaveEnabled=false;web.CoreWebView2.Settings.IsGeneralAutofillEnabled=false;
  // Mapear únicamente los archivos distribuidos con la aplicación.
  web.CoreWebView2.SetVirtualHostNameToFolderMapping("appassets.androidplatform.net",content,CoreWebView2HostResourceAccessKind.DenyCors);
  web.CoreWebView2.NavigationStarting+=(s,e)=>{if(e.Uri!=StartUrl)e.Cancel=true;};
  web.CoreWebView2.FrameNavigationStarting+=(s,e)=>{e.Cancel=true;};
  web.CoreWebView2.NewWindowRequested+=(s,e)=>{e.Handled=true;};
  web.CoreWebView2.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
  web.CoreWebView2.WebMessageReceived+=(sender2,e)=>{if(e.Source!=StartUrl)return;try{var obj=new System.Web.Script.Serialization.JavaScriptSerializer(){MaxJsonLength=44000000}.Deserialize<System.Collections.Generic.Dictionary<string,string>>(e.WebMessageAsJson);if(!obj.ContainsKey("type")||obj["type"]!="exportExcel"||!obj.ContainsKey("data")||obj["data"].Length>43000000)return;byte[] bytes=Convert.FromBase64String(obj["data"]);if(bytes.Length<4||bytes.Length>32000000||bytes[0]!=80||bytes[1]!=75)return;using(var dialog=new SaveFileDialog()){dialog.Filter="Excel (*.xlsx)|*.xlsx";dialog.FileName="Hilva-ventas.xlsx";dialog.DefaultExt="xlsx";dialog.AddExtension=true;if(dialog.ShowDialog(this)==DialogResult.OK){File.WriteAllBytes(dialog.FileName,bytes);MessageBox.Show(this,"Excel guardado.","Hilva");}}}catch{MessageBox.Show(this,"No se pudo guardar el Excel.","Hilva");}};
  web.CoreWebView2.DownloadStarting+=(s,e)=>{e.Cancel=true;};
  web.CoreWebView2.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
  web.CoreWebView2.WebResourceRequested+=(s,e)=>{Uri uri;if(!Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out uri)||!(uri.Scheme=="https"&&(uri.Host=="appassets.androidplatform.net"&&uri.AbsolutePath.StartsWith("/assets/")||(backendHost.Length>0&&uri.Host==backendHost&&uri.IsDefaultPort)))&&uri.Scheme!="data"&&uri.Scheme!="blob")e.Response=environment.CreateWebResourceResponse(new MemoryStream(new byte[0]),403,"Blocked","Content-Type: text/plain");};
  web.CoreWebView2.AddHostObjectToScript("sessionVault",new SessionVault(dataDirectory));
  await web.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("if(location.origin==='https://appassets.androidplatform.net'){globalThis.HilvaDesktop=true;Object.defineProperty(globalThis,'NativeSession',{value:chrome.webview.hostObjects.sync.sessionVault,writable:false});}");
  if(smoke)web.CoreWebView2.NavigationCompleted+=async(s,e)=>{try{string result=await web.CoreWebView2.ExecuteScriptAsync("(()=>{SessionStore.save('bridge-test');const persisted=SessionStore.read()==='bridge-test';SessionStore.clear();return JSON.stringify({loaded:!!document.querySelector('#signup'),title:document.title,bridge:typeof NativeSession,persisted,cleared:!SessionStore.read()});})()");File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"smoke-test.txt"),result);}catch(Exception ex){File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"smoke-test.txt"),"FAIL: "+ex.ToString());}Close();};
  web.CoreWebView2.Navigate(StartUrl);
 }catch(Exception ex){File.WriteAllText(Path.Combine(dataDirectory,"startup-error.txt"),ex.ToString());if(!smoke)MessageBox.Show("No se pudo abrir Hilva. Comprobá que Microsoft Edge WebView2 Runtime esté instalado.\n\n"+ex.Message,"Hilva",MessageBoxButtons.OK,MessageBoxIcon.Error);Close();}}
 protected override void Dispose(bool disposing){if(disposing)web.Dispose();base.Dispose(disposing);}
}
public static class Program {
 [STAThread] public static void Main(string[] args){
  string data=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Hilva-Development");
  Directory.CreateDirectory(data);
  if(args.Length==1&&args[0]=="--smoke-test"){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);Application.Run(new HilvaWindow(Path.Combine(Path.GetTempPath(),"Hilva-smoke-"+Guid.NewGuid().ToString("N")),true));return;}
  if(args.Length==1&&args[0]=="--self-test"){
   string test=Path.Combine(Path.GetTempPath(),"Hilva-test-"+Guid.NewGuid().ToString("N"));
   try{var vault=new SessionVault(test);if(!vault.save("session-test"))throw new Exception("save");if(vault.read()!="session-test")throw new Exception("read");if(Encoding.UTF8.GetString(File.ReadAllBytes(Path.Combine(test,"session.bin"))).Contains("session-test"))throw new Exception("plaintext");if(!vault.clear()||vault.read()!="")throw new Exception("clear");File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"self-test.txt"),"PASS: DPAPI CurrentUser save/read/clear; no plaintext tokens.");Environment.ExitCode=0;}catch(Exception e){File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"self-test.txt"),"FAIL: "+e.Message);Environment.ExitCode=1;}finally{if(Directory.Exists(test))Directory.Delete(test,true);}return;
  }
  bool created;using(var mutex=new Mutex(true,"Local\\Hilva-Development-"+Environment.UserName,out created)){
   if(!created){MessageBox.Show("Hilva ya está abierta. Buscala en la barra de tareas.","Hilva");return;}
   Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);Application.Run(new HilvaWindow(data));
  }
 }
}
