const SDK = globalThis.SDK;

const PLUGIN_CLASS = SDK.Plugins.sgtconti_unity_ads;

PLUGIN_CLASS.Instance = class UnityAdsInstance extends SDK.IInstanceBase
{
	constructor(sdkType, inst)
	{
		super(sdkType, inst);
	}
};
