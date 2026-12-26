const SDK = globalThis.SDK;

const PLUGIN_CLASS = SDK.Plugins.sgtconti_unity_ads;

PLUGIN_CLASS.Type = class UnityAdsType extends SDK.ITypeBase
{
	constructor(sdkPlugin, iObjectType)
	{
		super(sdkPlugin, iObjectType);
	}
};
