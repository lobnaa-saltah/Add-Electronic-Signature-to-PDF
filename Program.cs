using AddSignature.Services;
using System.Reflection;
using System.Runtime.InteropServices;

Environment.SetEnvironmentVariable("ASPNETCORE_HOSTINGSTARTUPASSEMBLIES", "");

AppDomain.CurrentDomain.AssemblyResolve += (sender, args) =>
{
    var requested = new AssemblyName(args.Name);
    if (string.Equals(requested.Name, "netstandard", StringComparison.OrdinalIgnoreCase))
    {
        var localDll = Path.Combine(AppContext.BaseDirectory, "netstandard.dll");
        if (File.Exists(localDll))
        {
            return Assembly.LoadFrom(localDll);
        }

        var runtimeDir = RuntimeEnvironment.GetRuntimeDirectory();
        var sharedDll = Path.Combine(runtimeDir, "netstandard.dll");
        if (File.Exists(sharedDll))
        {
            return Assembly.LoadFrom(sharedDll);
        }

        return typeof(object).Assembly;
    }
    return null;
};

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllersWithViews();
builder.Services.AddHttpContextAccessor();
builder.Services.AddSingleton<IServerErrorLogger, ServerErrorLogger>();
builder.Services.AddScoped<IPdfProcessingService, PdfProcessingService>();

var app = builder.Build();

app.Use(async (context, next) =>
{
    try
    {
        await next();
    }
    catch (Exception ex)
    {
        var fileLogger = context.RequestServices.GetService<IServerErrorLogger>();
        fileLogger?.LogError(
            source: "Server.UnhandledException",
            message: ex.Message,
            exception: ex,
            httpContext: context,
            severity: "CRITICAL");
        throw;
    }
});

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Home/Error");
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.UseStaticFiles();

app.UseRouting();

app.UseAuthorization();

app.MapControllers();

app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.Run();
